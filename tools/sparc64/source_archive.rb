# frozen_string_literal: true

require 'fileutils'
require 'json'
require 'open3'
require 'tmpdir'
require_relative '../raised_board'

module WebSparc64
  # Collect the sources and notices for distribution. The original Verilog
  # is never added to the Verilator file list. The WASM build takes the
  # SystemVerilog emitted from the editable Ruby tree in rtl/s1_top.sv.
  module SourceArchive
    module_function

    NOTICE = '/* Modified by the CIRCT workspace on 2026-12-30. See stage.patch. */ '

    def write(workspace, dir, root, record)
      input_dir = File.join(dir, 'inputs')
      metadata = JSON.parse(File.read(File.join(root, 'import_report.json')))
      Dir.mktmpdir('sparc64-inputs') do |tmp|
        importer = RHDL::Examples::SPARC64::Import::SystemImporter.new(
          top: 's1_top',
          patches_dir: Integration::ImportPatchSet.patches_dir(fast_boot: true),
          workspace_dir: tmp, output_dir: File.join(tmp, 'unused')
        )
        bundle = importer.write_import_source_bundle(workspace: tmp)
        unless metadata.fetch('provenance') == bundle.fetch(:provenance)
          raise 'SPARC64 inputs do not match the import report. Check the reference checkout, patches and models.'
        end

        FileUtils.cp_r(bundle.fetch(:staged_root), input_dir)
      end

      # Ruby json versions differ in how they indent empty arrays. Validate
      # the staged manifest, then use the import's exact spelling in both
      # locations to keep source archives reproducible across SDKs.
      manifest = File.join(input_dir, 'source_manifest.json')
      recorded = File.join(root, 'source_manifest.json')
      unless JSON.parse(File.read(manifest)) == JSON.parse(File.read(recorded))
        raise 'SPARC64 staged input manifest differs from the raised source'
      end
      FileUtils.cp(recorded, manifest)

      raised_dir = File.join(dir, 'raised')
      RaisedBoard.source_paths(root).each do |name|
        target = File.join(raised_dir, name)
        FileUtils.mkdir_p(File.dirname(target))
        FileUtils.cp(File.join(root, name), target)
      end
      RaisedBoard.verify!(record, root: raised_dir, top: 's1_top')
      File.write(File.join(dir, 'provenance.json'), JSON.pretty_generate(record) + "\n")
      FileUtils.cp(File.join(workspace, 'LICENSE'), File.join(dir, 'LICENSE.workspace'))
      FileUtils.mkdir_p(File.join(dir, 'tools/sparc64'))
      %w[raised_board.rb raised_hierarchy.rb verilator.version sparc64/build.rb sparc64/source_archive.rb
         sparc64/adapter.cpp sparc64/rebuild.sh].each do |file|
        FileUtils.cp(File.join(__dir__, '..', file), File.join(dir, 'tools', file))
      end

      reference = Integration::ImportLoader::DEFAULT_REFERENCE_ROOT
      write_delta(dir, input_dir, reference)
      # Keep the compiler inputs and stage.patch exact. Add a reversible
      # notice only to the distributed copies of modified reference files.
      metadata.fetch('provenance').fetch('files').each do |name, entry|
        next if entry.fetch('source_sha256') == entry.fetch('staged_sha256')

        path = File.join(input_dir, name)
        staged = File.binread(path)
        raise "SPARC64 staged file changed: #{name}" unless Digest::SHA256.hexdigest(staged) == entry.fetch('staged_sha256')

        File.binwrite(path, NOTICE + staged)
      end
      sha, status = Open3.capture2('git', '-C', reference, 'rev-parse', 'HEAD')
      raise 'Missing SPARC64 reference revision' unless status.success?

      File.write(File.join(dir, 'BUILD.txt'), <<~TEXT)
        Rebuild the SPARC64 dual-core simulator from this directory with

          bash rebuild.sh /path/to/output

        This requires Bash, GNU xargs, Verilator #{File.read(File.join(dir, 'verilator.version')).strip} and Emscripten 4.0.12.
        The standalone build compiles rtl/s1_top.sv and the included C++
        adapter. It needs no Ruby, firmware or external repository. The
        web application supplies its guest program independently.

        The editable Ruby is under raised/. Its import report identifies
        the source of each module. inputs/ holds the corresponding Verilog
        translation unit, headers, source manifest and memory models. The
        notices remain in the original files. stage.patch records changes
        relative to https://github.com/freecores/sparc64soc #{sha.strip}.
        The hardware came from the S1 fast-boot profile, with scheduling
        and register-file forwarding patches listed in the source manifest.

        stage.patch and the source manifest describe the exact compiler inputs.
        In this archive only, the first line of each modified reference file
        in inputs/ starts with the following comment and one space.

          #{NOTICE.rstrip}

        To reproduce staged_sha256, remove this prefix, including the space,
        from files with different source_sha256 and staged_sha256 values.
        The prefix adds no lines. All original notices are preserved.

        To change the design and regenerate SystemVerilog, use the CIRCT
        workspace at https://github.com/circtio/circt-workspace with its
        locked Ruby dependencies, CIRCT tools and pinned SPARC64 reference.
        Copy the edited raised/ tree to examples/sparc64/raised/s1_top/
        in that workspace. From this extracted archive, run

          export BUNDLE_GEMFILE="$CIRCT_WORKSPACE_ROOT/Gemfile"
          bundle exec ruby tools/sparc64/build.rb "$CIRCT_WORKSPACE_ROOT" /path/to/new/output --source-only
          bash /path/to/new/output/source/rebuild.sh /path/to/new/output

        The generator compiles Ruby to FIRRTL, lowers and exports SystemVerilog,
        and reuses the workspace's Verilator runner to generate the browser ABI.
        std_abi_wrapper_s1_top.cpp includes the native Wishbone cycle logic.
        provenance.json identifies the exact input and generated files by SHA-256.
      TEXT
    end

    def write_delta(dir, input_dir, reference)
      File.open(File.join(dir, 'stage.patch'), 'wb') do |patch|
        Dir.glob('**/*', base: input_dir).sort.each do |name|
          staged = File.join(input_dir, name)
          next unless File.file?(staged)
          next if name == 'source_manifest.json'

          raw = File.join(reference, name)
          next if File.file?(raw) && FileUtils.compare_file(raw, staged)

          original = File.file?(raw) ? raw : File::NULL
          before = original == File::NULL ? File::NULL : "a/#{name}"
          diff, status = Open3.capture2('diff', '-u', '-L', before, '-L', "b/#{name}", original, staged)
          raise "Cannot compare #{name}" unless status.exitstatus == 1

          patch.write(diff)
        end
      end
    end
  end
end

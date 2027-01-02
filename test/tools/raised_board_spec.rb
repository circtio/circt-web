# frozen_string_literal: true

# Run with the workspace's bundle. The standalone web CI verifies the
# checked-in binaries without requiring a second repository or toolchain.
require 'fileutils'
require 'open3'
require 'tmpdir'
require 'rubygems/package'
require 'stringio'
require 'zlib'
require_relative '../../tools/ao486/build'
require_relative '../../tools/sparc64/build'
require_relative '../../tools/processors/verify'

RSpec.describe 'Web models built from raised Ruby' do
  it 'detects an edited NVDLA register program or moved Ruby module without vendor RTL' do
    Dir.mktmpdir do |tmp|
      base = File.join(tmp, 'examples/nvdla')
      FileUtils.mkdir_p(base)
      %w[system simulation].each { |dir| FileUtils.cp_r(File.join(ROOT, 'examples/nvdla', dir), base) }
      check = -> { ProcessorSources.verify!('nvdla', tmp) }
      expect(&check).to output(/nvdla matches/).to_stdout

      File.open(File.join(base, 'simulation/layer.hpp'), 'a') { |f| f.puts '// changed filter' }
      expect(&check).to raise_error(/board driver changed/)
      File.rename(File.join(base, 'system/nv_nvdla.rb'), File.join(base, 'system/moved.rb'))
      expect(&check).to raise_error(/does not match the editable design/)
    end
  end

  %w[ao486 sparc64].each do |id|
    it "rejects a changed #{id} adapter, generator or pin file before compiling a design" do
      Dir.mktmpdir do |tmp|
        tools = File.join(tmp, 'tools')
        FileUtils.mkdir_p(tools)
        FileUtils.cp_r(File.join(WEB, 'tools', id), tools)
        FileUtils.cp(File.join(WEB, 'tools/verilator.version'), tools)
        assets = File.join(WEB, 'assets', id)
        ports = File.join(tmp, 'ports.json')
        FileUtils.cp(File.join(assets, 'ports.json'), ports)
        record = JSON.parse(File.read(File.join(assets, 'provenance.json')))
        verify = -> { RaisedBoard.verify_build!(record, id: id, workspace: ROOT, tools: tools, assets: tmp) }
        expect(verify.call).to be(true)
        [File.join(tools, id, 'adapter.cpp'), File.join(tools, id, 'build.rb'),
         File.join(tools, 'verilator.version'), ports].each do |path|
          original = File.binread(path)
          File.binwrite(path, original + 'changed')
          expect { verify.call }.to raise_error(/stale/i)
          File.binwrite(path, original)
        end
      end
    end
  end

  it 'ties the AO486 binary to the actual generated wrapper, even with identical adapter and pins' do
    assets = Web486::DIR
    record = JSON.parse(File.read(File.join(assets, 'provenance.json')))
    hierarchy = File.read(File.join(assets, 'hierarchy.json'))
    Dir.mktmpdir do |dir|
      allow(Web486).to receive(:wrapper).and_return(Web486.wrapper + "\n// changed generated ABI\n")
      generated = Web486.prepare(dir)
      expected = record.fetch('abi')
      expect(generated.except('generated')).to eq(expected.except('generated'))
      expect(generated.dig('generated', 'adapter.cpp')).not_to eq(expected.dig('generated', 'adapter.cpp'))
      expect { RaisedBoard.verify_fresh!(assets, record.merge('abi' => generated), hierarchy) }.to raise_error(/abi/)
    end
  end

  it 'rejects a stale full-system adapter, generated CPU or source manifest' do
    Dir.mktmpdir do |tmp|
      tools = File.join(tmp, 'tools')
      FileUtils.mkdir_p(tools)
      FileUtils.cp_r(File.join(WEB, 'tools/ao486'), tools)
      %w[verilator.version verilator_hierarchy.py].each { |name| FileUtils.cp(File.join(WEB, 'tools', name), tools) }
      assets = Web486::DIR
      %w[system_ports.json system_provenance.json].each { |name| FileUtils.cp(File.join(assets, name), tmp) }
      cpu = JSON.parse(File.read(File.join(assets, 'provenance.json')))
      verify = -> { RaisedBoard.verify_system!(tmp, cpu: cpu, workspace: ROOT, tools: tools) }
      expect(verify.call).to be(true)
      %w[ao486/system/board.hpp ao486/system/rtl/prepare.py ao486/system/pins.def
         verilator.version verilator_hierarchy.py].each do |name|
        path = File.join(tools, name)
        original = File.binread(path)
        File.binwrite(path, original + 'changed')
        expect { verify.call }.to raise_error(/stale/)
        File.binwrite(path, original)
      end
      path = File.join(tmp, 'system_provenance.json')
      record = JSON.parse(File.read(path))
      record.fetch('abi').fetch('generated')['ao486.sv'] = 'changed'
      File.write(path, JSON.generate(record))
      expect { verify.call }.to raise_error(/CPU differs/)
      FileUtils.cp(File.join(assets, 'system_provenance.json'), path)
      cpu['ruby'] = 'changed'
      expect { verify.call }.to raise_error(/CPU differs/)
    end
  end

  it 'uses the current CPU-only startup writes in the browser' do
    patches, err, status = Open3.capture3(RbConfig.ruby, File.join(WEB, 'tools/ao486/generate_bootstrap.rb'), ROOT)
    expect(status).to be_success, err
    expect(patches).to eq(File.read(File.join(WEB, 'app/components/ao486/boot_patches.ts')))
  end

  it 'ships the editable CPU and the generated SV in the full-system source offer' do
    assets = Web486::DIR
    record = JSON.parse(File.read(File.join(assets, 'system_provenance.json')))
    source = Zlib::GzipReader.open(File.join(assets, 'system_source.tar.gz'), &:read)
    hashes = {}
    Gem::Package::TarReader.new(StringIO.new(source)) do |tar|
      tar.each do |entry|
        name = entry.full_name.delete_prefix('ao486-system/')
        data = entry.read
        expect(hashes).not_to have_key(name)
        hashes[name] = Digest::SHA256.hexdigest(data)
        expect(JSON.parse(data)).to eq(record.fetch('cpu')) if name == 'derived/cpu.json'
      end
    end
    expect(hashes).to include('derived/cpu.json', 'BUILD.txt')
    expect(hashes.fetch('derived/ao486.sv')).to eq(record.fetch('cpu').fetch('verilog'))
    expect(hashes.keys.grep(/\.(?:rom|img|gb)$/i)).to be_empty
    scripts = Dir.glob('tools/ao486/system/{*,{rtl,test}/*}.{hpp,cpp,py,def,vlt,sv}', base: WEB)
    scripts.concat(%w[tools/raised_board.rb tools/ao486/raised_cpu.rb tools/ao486/system/rtl/README.md])
    expect(hashes.slice(*scripts)).to eq(RaisedBoard.hashes(WEB, scripts))
    root = 'examples/ao486/raised'
    files = RaisedBoard.source_paths(File.join(ROOT, root)).map { |name| File.join(root, name) }
    files << 'examples/ao486/utilities/runners/runtime_design.rb'
    expect(hashes.slice(*files)).to eq(RaisedBoard.hashes(ROOT, files))
  end

  it 'observes the two SPARC64 cores at generated hardware boundaries' do
    runner = WebSparc64::Runner.new(source_kind: :rhdl_verilog, compile_now: false,
                                   source_bundle: WebSparc64::Runner::GeneratedSourceBundle.new(top_module: 's1_top'))
    pins = WebSparc64.samples(runner)
    2.times do |i|
      expect(pins.fetch("core#{i}_completion")).to eq([4, runner.send(:debug_signal_expression, "sparc_#{i}__ifu__swl__completion")])
      expect(pins.fetch("core#{i}_pc_lo").last).to include("sparc_#{i}__DOT__ifu__DOT__errdp__DOT__fdp_erb_pc_f")
    end
  end

  it 'traces named wires emitted by FIRRTL and stops at computed signals' do
    result = Struct.new(:id, :width)
    op = Struct.new(:name, :operands, :results)
    ports = [double(name: 'a', direction: :in, width: 1), double(name: 'b', direction: :out, width: 1),
             double(name: 'c', direction: :out, width: 1)]
    operations = [op.new('hw.wire', [2], [result.new(1, 1)]),
                  op.new('hw.wire', [0], [result.new(2, 1)]),
                  op.new('seq.compreg', [0], [result.new(3, 1)]),
                  op.new('hw.output', [1, 3], [])]
    mod = double(ports: ports, operations: operations, instances: [])
    design = double(top_name: 'cpu', hierarchy: { 'cpu' => mod })
    root = JSON.parse(RaisedHierarchy.generate(design))
    expect(root.fetch('assigns')).to eq([{ 'target' => 'b', 'expr' => { 'kind' => 'signal', 'name' => 'a', 'width' => 1 } }])
  end

  it 'shares the AO486 host ABI including public history pins without Verilator internals' do
    wrapper = Web486.wrapper
    expect(wrapper).to include('#include "pc.hpp"')
    expect(wrapper).not_to include(File.dirname(Web486::CPU::HEADER))
    expect(wrapper).not_to match(/rootp|___024root/)
    Web486::CPU::HISTORY_PINS.each_value do |pin|
      expect(Web486::PINS).to include(pin)
      expect(wrapper).to include("return dut->#{pin};")
    end
  end

  context 'with a raised tree' do
    around do |example|
      Dir.mktmpdir do |root|
        @root = root
        File.write(File.join(root, 'ao486.rb'), 'class Cpu; end')
        File.write(File.join(root, 'import_report.json'), JSON.generate(top: 'ao486', modules: { ao486: {}, pipeline: {} }))
        File.write(File.join(root, 'ao486.sv'), 'module ao486(); endmodule')
        example.run
      end
    end

    let(:source_map) { { 'ao486' => :generated, 'pipeline' => :generated } }
    let(:design) do
      pipeline = { 'frontend' => 'ruby', 'construction' => 'circt.construction.v2', 'lowering' => 'firrtl' }
      double(top_name: 'ao486', provenance: pipeline, hierarchy_names: %w[ao486 pipeline],
             source_map: source_map, firrtl: 'FIRRTL', mlir: 'HW')
    end
    let(:provenance) do
      RaisedBoard.record(root: @root, top: 'ao486', design: design, verilog_path: File.join(@root, 'ao486.sv'))
    end

    it 'binds the editable source tree to the generated hardware, independent of checkout path' do
      expect(provenance).to include('frontend' => 'ruby', 'construction' => 'circt.construction.v2',
                                    'lowering' => 'firrtl', 'top' => 'ao486', 'modules' => 2)
      expect(provenance.fetch('firrtl')).to eq(Digest::SHA256.hexdigest('FIRRTL'))
      expect(provenance.fetch('mlir')).to eq(Digest::SHA256.hexdigest('HW'))
      expect(provenance.fetch('verilog')).to eq(Digest::SHA256.hexdigest('module ao486(); endmodule'))
      Dir.mktmpdir do |copy|
        FileUtils.cp_r(@root + '/.', copy)
        expect(RaisedBoard.verify!(provenance, root: copy, top: 'ao486')).to be(true)
        File.write(File.join(copy, 'ao486.rb'), 'class Cpu; input :reset; end')
        expect { RaisedBoard.verify!(provenance, root: copy, top: 'ao486') }.to raise_error(/stale/i)
      end
    end

    it 'rejects mismatched configuration, import metadata and hardware hierarchy' do
      expect { RaisedBoard.verify!(provenance, root: @root, top: 's1_top') }.to raise_error(/top/i)
      File.write(File.join(@root, 'import_report.json'), JSON.generate(top: 'ao486', config: 'changed'))
      expect { RaisedBoard.verify!(provenance, root: @root, top: 'ao486') }.to raise_error(/stale/i)
    end

    it 'includes a separate source manifest when present in the raised tree' do
      original = provenance
      File.write(File.join(@root, 'source_manifest.json'), JSON.generate(defines: { 'FPGA_SYN' => 1 }))
      expect { RaisedBoard.verify!(original, root: @root, top: 'ao486') }.to raise_error(/stale/i)
    end

    it 'rejects a legacy build even when the Ruby, FIRRTL and exported hashes match' do
      legacy = provenance.except('construction')
      expect { RaisedBoard.verify!(legacy, root: @root, top: 'ao486') }.to raise_error(/typed Ruby/)
      allow(design).to receive(:provenance).and_return(design.provenance.merge('construction' => 'circt.construction.v1'))
      expect { RaisedBoard.record(root: @root, top: 'ao486', design: design, verilog_path: File.join(@root, 'ao486.sv')) }
        .to raise_error(/typed Ruby/)
    end

    it 'rejects direct HW or a single imported module mixed into generated Ruby' do
      source_map['pipeline'] = :source
      expect { provenance }.to raise_error(/generated/i)
      source_map['pipeline'] = :generated
      allow(design).to receive(:provenance).and_return('frontend' => 'mlir')
      expect { provenance }.to raise_error(/Ruby.*FIRRTL/)
    end

    it 'rejects a different generated hierarchy that happens to have the same top' do
      source_map['unrelated'] = source_map.delete('pipeline')
      expect { provenance }.to raise_error(/import report/)
    end

    it 'checks the reachable module names from the compiled design as well as the source map' do
      allow(design).to receive(:hierarchy_names).and_return(%w[ao486])
      expect { provenance }.to raise_error(/import report/)
    end

    it 'checks fresh lowering and the actual explorer hierarchy, even with unchanged Ruby' do
      File.write(File.join(@root, 'provenance.json'), JSON.generate(provenance))
      File.write(File.join(@root, 'hierarchy.json'), 'diagram')
      expect(RaisedBoard.verify_fresh!(@root, provenance, 'diagram')).to be(true)
      changed = provenance.merge('verilog' => Digest::SHA256.hexdigest('different CPU'))
      expect { RaisedBoard.verify_fresh!(@root, changed, 'diagram') }.to raise_error(/verilog/)
      expect { RaisedBoard.verify_fresh!(@root, provenance, 'stale') }.to raise_error(/hierarchy/)
    end
  end
end

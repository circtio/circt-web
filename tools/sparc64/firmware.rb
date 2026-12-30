# frozen_string_literal: true

# ruby tools/sparc64/firmware.rb /path/to/circt-workspace /path/to/output
# Requires SPARCV9-capable llvm-mc, ld.lld, llvm-objcopy and llvm-nm.
require 'fileutils'
require 'json'
require 'open3'
require 'tmpdir'

module Sparc64Firmware
  def self.generate(workspace, output)
    source = File.expand_path('examples/sparc64/utilities/integration', workspace)
    require File.join(source, 'programs')
    require File.join(source, 'image_builder')
    integration = RHDL::Examples::SPARC64::Integration
    program = integration::Programs.fetch(:dual_core_triangle)

    FileUtils.mkdir_p(output)
    Dir.mktmpdir('images-', output) do |dir|
      image = integration::ProgramImageBuilder.new(cache_root: dir).build(program)
      # Use the linked image's symbols so RAM layout and dimensions follow
      # the assembled program. All three symbols are absolute constants.
      nm = integration::Toolchain.require_tool!('llvm-nm')
      symbols, status = Open3.capture2e(nm, '--defined-only', '--format=posix', image.program_elf_path)
      raise "llvm-nm failed: #{symbols}" unless status.success?

      constants = symbols.scan(/^(\w+)\s+[aA]\s+([\da-f]+)\b/i).to_h
      frame = constants.fetch('FRAMEBUFFER').hex
      stride = constants.fetch('ROW_BYTES').hex
      height = 2 * constants.fetch('ROWS_PER_CORE').hex
      unless stride.positive? && (stride % 8).zero? && height == program.expected_value &&
             frame >= integration::MAILBOX_STATUS + integration::CONTROL_BLOCK_BYTES &&
             frame + stride * height <= integration::BOOT_PROM_ALIAS_BASE
        raise 'Invalid W1 framebuffer layout'
      end

      metadata = {
        name: program.name, programBase: integration::PROGRAM_BASE,
        frameBase: frame, width: stride * 8, height: height,
        bootAliases: [0, integration::BOOT_PROM_ALIAS_BASE, integration::FLASH_BOOT_BASE, integration::POWER_ON_PROM_BASE],
        mailboxBase: integration::MAILBOX_STATUS, mailboxSize: integration::CONTROL_BLOCK_BYTES,
        maxCycles: program.max_cycles
      }
      File.binwrite(File.join(output, 'boot.bin'), image.boot_bytes)
      File.binwrite(File.join(output, 'program.bin'), image.program_bytes)
      File.write(File.join(output, 'firmware.json'), JSON.pretty_generate(metadata) + "\n")
      metadata
    end
  end
end

Sparc64Firmware.generate(ARGV.fetch(0), ARGV.fetch(1)) if $PROGRAM_NAME == __FILE__

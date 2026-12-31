# frozen_string_literal: true

# Prepare the native diagnostic inputs once. Neither Sun's toolchain nor
# a filesystem is needed by the browser.
require 'fileutils'

workspace, output = ARGV.map { |path| File.expand_path(path) }
abort 'Usage: ruby chip8.rb WORKSPACE NEW_DIRECTORY' unless output
require File.join(workspace, 'examples/sparc_t1/utilities/execution')
Dir.mkdir(output)
image = File.join(output, 'image')
SparcT1::Diagnostics.build('tso_fs8cvs:chip8', out_dir: image)
diag = SparcT1::Diagnostics.load(image)
SparcT1::Simulator.write_program(File.join(output, 'program.txt'), diag)
SparcT1::L2::Preload.write(File.join(output, 'load.txt'), diag, profile: :raised)

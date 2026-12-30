// Behavioral equivalents for the Cyclone V memories used by AO486's system.
// No device or CPU logic is implemented here. The FPGA initializes its block
// RAM to zero, and Verilator is built with --x-initial 0.

// L1/L2 data arrays. Port A writes byte lanes at clock0. The registered
// port B address selects a 32-bit word, including both halves of L2's
// 64-bit data port. The two ports use different *word* address spaces.
module board_altsyncram #(
    parameter address_aclr_b="NONE", address_reg_b="CLOCK0", byte_size=8,
              clock_enable_input_a="BYPASS", clock_enable_input_b="BYPASS",
              clock_enable_output_b="BYPASS", intended_device_family="Cyclone V",
              lpm_type="altsyncram", numwords_a=256, numwords_b=256,
              operation_mode="DUAL_PORT", outdata_aclr_b="NONE",
              outdata_reg_b="UNREGISTERED", power_up_uninitialized="FALSE",
              read_during_write_mode_mixed_ports="DONT_CARE",
              widthad_a=8, widthad_b=8, width_a=32, width_b=32,
              width_byteena_a=4
) (
    input clock0, clock1, clocken0, clocken1, clocken2, clocken3,
    input aclr0, aclr1, addressstall_a, addressstall_b,
    input [widthad_a-1:0] address_a,
    input [widthad_b-1:0] address_b,
    input [width_a-1:0] data_a,
    input [width_b-1:0] data_b,
    input [width_byteena_a-1:0] byteena_a,
    input byteena_b, wren_a, wren_b, rden_a, rden_b,
    output [width_a-1:0] q_a,
    output [width_b-1:0] q_b,
    output [2:0] eccstatus
);
    localparam RATIO = width_a / width_b;
    initial if (width_b != 32 || (width_a != 32 && width_a != 64)
            || width_byteena_a * 8 != width_a || numwords_a * RATIO != numwords_b
            || address_reg_b != "CLOCK0" || operation_mode != "DUAL_PORT")
        $fatal(1, "Unexpected AO486 cache geometry");
    reg [width_a-1:0] mem [0:numwords_a-1];
    reg [widthad_b-1:0] read_addr;
    always @(posedge clock0) begin
        if (!addressstall_b && rden_b) read_addr <= address_b;
        if (!addressstall_a && wren_a)
            for (int i=0; i<width_byteena_a; i++)
                if (byteena_a[i]) mem[address_a][8*i+:8] <= data_a[8*i+:8];
    end
    assign q_b = mem[read_addr / RATIO][(read_addr % RATIO) * width_b+:width_b];
    // The DUAL_PORT instances have no read data on port A and no ECC.
    assign q_a = 0;
    assign eccstatus = 0;
endmodule

// MLAB cache tag/dirty/LRU arrays and the instruction snoop FIFO.
// Combinational read and registered whole-word write.
module board_altdpram #(
    parameter indata_aclr="OFF", indata_reg="INCLOCK",
              intended_device_family="Cyclone V", lpm_type="altdpram",
              outdata_aclr="OFF", outdata_reg="UNREGISTERED",
              ram_block_type="MLAB", rdaddress_aclr="OFF",
              rdaddress_reg="UNREGISTERED", rdcontrol_aclr="OFF",
              rdcontrol_reg="UNREGISTERED",
              read_during_write_mode_mixed_ports="CONSTRAINED_DONT_CARE",
              width=8, widthad=8, width_byteena=1, wraddress_aclr="OFF",
              wraddress_reg="INCLOCK", wrcontrol_aclr="OFF", wrcontrol_reg="INCLOCK"
) (
    input inclock, outclock, wren,
    input [width-1:0] data,
    input [widthad-1:0] rdaddress, wraddress,
    input tri1 byteena, inclocken, outclocken, rden,
    input tri0 aclr, sclr, rdaddressstall, wraddressstall,
    output [width-1:0] q
);
    initial if (width_byteena != 1 || rdaddress_reg != "UNREGISTERED" ||
                outdata_reg != "UNREGISTERED" || indata_reg != "INCLOCK")
        $fatal(1, "Unexpected AO486 MLAB configuration");
    reg [width-1:0] mem [0:(1<<widthad)-1];
    always @(posedge inclock)
        if (inclocken && wren && byteena && !wraddressstall) mem[wraddress] <= data;
    assign q = mem[rdaddress];
endmodule

// rtl/common/bram.vhd uses altera_mf. Only equal-width configurations
// with a host write/read port and an independently clocked scanout read
// port occur in VGA, including the palette and DAC.
module dpram_difclk #(
    parameter addr_width_a=8, data_width_a=8, addr_width_b=8, data_width_b=8
) (
    input clk_a, clk_b, enable_b, wren_a,
    input [addr_width_a-1:0] address_a,
    input [addr_width_b-1:0] address_b,
    input [data_width_a-1:0] data_a,
    output [data_width_a-1:0] q_a,
    output [data_width_b-1:0] q_b
);
    initial if (addr_width_a != addr_width_b || data_width_a != data_width_b)
        $fatal(1, "Unexpected AO486 VGA dual-port geometry");
    reg [data_width_a-1:0] mem [0:(1<<addr_width_a)-1];
    reg [addr_width_a-1:0] addr_a;
    reg [addr_width_b-1:0] addr_b;
    always @(posedge clk_a) begin
        addr_a <= address_a;
        if (wren_a) mem[address_a] <= data_a;
    end
    always @(posedge clk_b) if (enable_b) addr_b <= address_b;
    assign q_a = mem[addr_a];
    assign q_b = mem[addr_b];
endmodule

// Same-clock dual-ported IDE sector buffers from bram.vhd.
module dpram #(parameter addr_width=8, data_width=8) (
    input clock, wren_a, wren_b,
    input [addr_width-1:0] address_a, address_b,
    input [data_width-1:0] data_a, data_b,
    output [data_width-1:0] q_a, q_b
);
    reg [data_width-1:0] mem [0:(1<<addr_width)-1];
    reg [addr_width-1:0] addr_a, addr_b;
    always @(posedge clock) begin
        addr_a <= address_a;
        addr_b <= address_b;
        if (wren_a) mem[address_a] <= data_a;
        if (wren_b) mem[address_b] <= data_b;
    end
    assign q_a = mem[addr_a];
    assign q_b = mem[addr_b];
endmodule

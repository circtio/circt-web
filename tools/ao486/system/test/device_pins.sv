// Exercise the same external pins as system.v with CPU and DMA test strobes.
module device_pins (
  input clk, reset,
  input [27:0] clock_rate,
  input [1:0] floppy_wp,
  input [5:0] bootcfg,
  input [15:0] mgmt_address, mgmt_writedata,
  input mgmt_write, mgmt_read,
  output [15:0] mgmt_readdata,
  output [1:0] fdd_request,
  output [2:0] ide0_request, ide1_request,
  input ps2_kbclk_in, ps2_kbdat_in, ps2_mouseclk_in, ps2_mousedat_in,
  output ps2_kbclk_out, ps2_kbdat_out,

  input [15:0] port,
  input [7:0] data,
  input rd, wr, dma_ack, dma_tc,
  output [7:0] key_data, rtc_data, dma_writedata, fdc_data,
  output irq1, irq6, dma_req
);
  assign ide0_request = 0;
  assign ide1_request = 0;
  wire fdc = port[15:3] == 13'h7e;
  wire rtc_cs = port[15:1] == 15'h38;
  wire mgmt_fdc = mgmt_address[15:8] == 8'hf2;
  floppy drive (
    .clk, .rst_n(~reset), .clock_rate, .wp(floppy_wp), .fdd0_inserted(),
    .mgmt_fddn(mgmt_address[7]), .mgmt_address(mgmt_address[3:0]),
    .mgmt_write(mgmt_fdc & mgmt_write), .mgmt_read(mgmt_fdc & mgmt_read),
    .mgmt_writedata, .mgmt_readdata, .request(fdd_request),
    .io_address(port[2:0]), .io_writedata(data), .io_readdata(fdc_data),
    .io_read(fdc & rd), .io_write(fdc & wr), .irq(irq6),
    .dma_req, .dma_ack, .dma_tc, .dma_readdata(8'd0), .dma_writedata
  );
  rtc clock_chip (
    .clk, .rst_n(~reset), .clock_rate, .bootcfg, .irq(),
    .mgmt_address(mgmt_address[7:0]), .mgmt_writedata(mgmt_writedata[7:0]),
    .mgmt_write(mgmt_write && mgmt_address[15:8] == 8'hf4),
    .io_address(port[0]), .io_read(rtc_cs & rd), .io_write(rtc_cs & wr),
    .io_writedata(data), .io_readdata(rtc_data)
  );
  ps2 controller (
    .clk, .rst_n(~reset), .irq_keyb(irq1), .irq_mouse(),
    .io_address(port[3:0]), .io_read(rd), .io_write(wr),
    .io_writedata(data), .io_readdata(key_data),
    .io_cs(port[15:3] == 13'hc), .ctl_cs(1'b0),
    .ps2_kbclk(ps2_kbclk_in), .ps2_kbdat(ps2_kbdat_in), .ps2_kbclk_out, .ps2_kbdat_out,
    .ps2_mouseclk(ps2_mouseclk_in), .ps2_mousedat(ps2_mousedat_in),
    .ps2_mouseclk_out(), .ps2_mousedat_out(), .output_a20_enable(), .output_reset_n(), .a20_enable()
  );
endmodule

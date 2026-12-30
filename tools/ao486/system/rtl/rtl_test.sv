// Focused checks against the staged MiSTer peripherals and FPGA memories.
// The testbench runs without firmware or the host simulator.
`timescale 1ns / 1ps
module rtl_test;
    localparam logic [27:0] RATE = 28'd50000000;
    bit clk, scan, reset = 1;
    task automatic tick;
        #1 clk = 1;
        #1 clk = 0;
        #1;
    endtask

    // Both cache layouts see the same write on their common low four lanes.
    bit [7:0] addr, rdaddr, mask;
    bit [63:0] data;
    bit wr, high;
    wire [31:0] l1_q, l2_q;
    wire [7:0] tag_q;
    board_altsyncram l1(
        .clock0(clk), .address_a(addr), .address_b(rdaddr),
        .addressstall_a(0), .addressstall_b(0), .wren_a(wr), .rden_b(1),
        .data_a(data[31:0]), .byteena_a(mask[3:0]), .q_b(l1_q));
    board_altsyncram #(.numwords_b(512), .widthad_b(9), .width_a(64), .width_byteena_a(8)) l2(
        .clock0(clk), .address_a(addr), .address_b({rdaddr,high}),
        .addressstall_a(0), .addressstall_b(0), .wren_a(wr), .rden_b(1),
        .data_a(data), .byteena_a(mask), .q_b(l2_q));
    // Leave byteena, inclocken and wraddressstall open like the real caches.
    board_altdpram tag_ram(.inclock(clk), .outclock(clk), .wraddress(addr),
        .rdaddress(rdaddr), .data(data[7:0]), .wren(wr), .q(tag_q));

    bit scan_enable, wr_b;
    wire [7:0] host_q, scan_q;
    wire [15:0] ide_a, ide_b;
    dpram_difclk #(16,8,16,8) plane(
        .clk_a(clk), .address_a({8'ha5,addr}), .data_a(data[7:0]),
        .wren_a(wr), .q_a(host_q), .clk_b(scan), .address_b({8'ha5,rdaddr}),
        .enable_b(scan_enable), .q_b(scan_q));
    dpram #(12,16) sector(
        .clock(clk), .address_a({4'hf,addr}), .address_b({4'hf,rdaddr}),
        .data_a(data[15:0]), .data_b(data[31:16]), .wren_a(wr), .wren_b(wr_b),
        .q_a(ide_a), .q_b(ide_b));

    task automatic check_memories;
        addr = 8'hfe; rdaddr = 8'hff;
        wr = 1; wr_b = 1; mask = '1; data = 64'h88776655_44332211;
        tick();
        if (host_q !== 8'h11 || ide_a !== 16'h2211 || ide_b !== 16'h4433)
            $fatal(1, "VGA/IDE same-port write-through");
        wr_b = 0; wr = 0; addr = 8'hff; rdaddr = 8'hfe;
        #1;
        if (l1_q !== 0 || l2_q !== 0 || host_q !== 8'h11 || tag_q !== 8'h11)
            $fatal(1, "registered cache and VGA addresses, asynchronous MLAB read");
        tick();
        if (l1_q !== 32'h44332211 || l2_q !== l1_q || host_q !== 0 ||
            ide_a !== 16'h4433 || ide_b !== 16'h2211)
            $fatal(1, "read latency or L2 low half");
        scan_enable = 1; #1 scan = 1; #1 scan = 0; #1;
        if (scan_q !== 8'h11) $fatal(1, "VGA independently clocked scan read");
        high = 1;
        tick();
        if (l2_q !== 32'h88776655) $fatal(1, "L2 high half");
        addr = 8'hfe; rdaddr = 8'hff; wr = 1;
        data = 64'h10203040_50607080; mask = 8'b10100101;
        // Hold the scan address without writing the selected location.
        scan_enable = 0; #1 scan = 1; #1 scan = 0; #1;
        if (scan_q !== 8'h11 || tag_q !== 0) $fatal(1, "VGA scan enable or tag address");
        tick();
        wr = 0; rdaddr = 8'hfe;
        tick();
        if (l2_q !== 32'h10773055 || l1_q !== 32'h44602280)
            $fatal(1, "cache byte enables: %x %x", l1_q, l2_q);
        high = 0;
        tick();
        if (l2_q !== l1_q) $fatal(1, "L2 low byte lanes");
    endtask

    // Clock the real peripherals above their output rates. An initializer
    // running on every edge instead of once makes these pulse counts zero.
    wire pixel_enable;
    vga video(.clk_sys(clk), .clk_vga(clk), .rst_n(!reset),
        .clock_rate_vga(RATE), .vga_ce(pixel_enable), .vga_f60(0), .vga_lores(0),
        .vga_border(0), .io_address(0), .io_read(0), .io_write(0), .io_writedata(0),
        .io_b_cs(0), .io_c_cs(0), .io_d_cs(0), .mem_address(0),
        .mem_read(0), .mem_write(0), .mem_writedata(0));
    rtc clock_chip(.clk(clk), .rst_n(!reset), .clock_rate(RATE), .io_address(0),
        .io_read(0), .io_write(0), .io_writedata(0), .bootcfg(0),
        .mgmt_address(0), .mgmt_write(0), .mgmt_writedata(0));
    joystick gameport(.clk(clk), .rst_n(!reset), .clock_rate(RATE),
        .dig_1(0), .dig_2(0), .ana_1(0), .ana_2(0), .mode(0), .timed(0),
        .dis(0), .read(0), .write(0));
    sound audio(.clk(clk), .clk_audio(clk), .rst_n(!reset), .clock_rate(RATE),
        .address(0), .read(0), .write(0), .writedata(0), .sb_cs(0), .fm_cs(0),
        .fm_mode(0), .cms_en(0), .dma_ack(0), .dma_readdata(0));

    task automatic check_clock_dividers;
        int pixels = 0, hz800 = 0, hz8192 = 0, us = 0, saa = 0, dsp = 0;
        int grav = 0, timed = 0;
        bit last = gameport.clk_grav;
        repeat (250000) begin // 5 ms at 50 MHz
            tick();
            if (pixel_enable) pixels++;
            if (clock_chip.ce_800hz) hz800++;
            if (clock_chip.ce_8192hz) hz8192++;
            if (audio.ce_1us) us++;
            if (audio.ce_saa) saa++;
            if (audio.sound_dsp_inst.ce_smp) dsp++;
            if (gameport.clk_grav != last) grav++;
            last = gameport.clk_grav;
            if (gameport.tick_1100ns) timed++;
        end
        if (pixels != 125875) $fatal(1, "VGA at 25.175 MHz: %d pixels", pixels);
        if (hz800 != 4 || !(hz8192 inside {[40:41]}))
            $fatal(1, "RTC enables: %d, %d", hz800, hz8192);
        if (us != 5000 || dsp != 5000 || !(saa inside {[35795:35796]}))
            $fatal(1, "sound enables: %d, %d, %d", us, dsp, saa);
        if (grav != 200 || !(timed inside {[4545:4546]}))
            $fatal(1, "game port enables: %d, %d", grav, timed);
    endtask

    // External TX-to-RX loopback exercises both synthesized UART variants.
    bit serial_cs, midi_cs, read, write;
    bit [2:0] port_addr;
    bit [7:0] txdata;
    wire serial_line, midi_line;
    wire [7:0] serial_out, midi_out;
    uart serial(.clk(clk), .br_clk(clk), .reset(reset), .cs(serial_cs),
        .address(port_addr), .write(write), .read(read), .writedata(txdata),
        .readdata(serial_out), .rx(serial_line), .tx(serial_line),
        .cts_n(0), .dcd_n(0), .dsr_n(0), .ri_n(1));
    mpu midi(.clk(clk), .br_clk(clk), .reset(reset), .cs(midi_cs), .double_rate(0),
        .address(port_addr[0]), .write(write), .read(read), .writedata(txdata),
        .readdata(midi_out), .rx(midi_line), .tx(midi_line));

    task automatic send(input bit [2:0] port, input bit [7:0] value);
        port_addr = port; txdata = value; write = 1; tick(); write = 0; tick();
    endtask
    task automatic receive(input bit [2:0] port, input bit [7:0] expected);
        port_addr = port; read = 1; tick(); read = 0; tick();
        if ((midi_cs ? midi_out : serial_out) !== expected)
            $fatal(1, "UART read %d expected %h, got %h", port, expected,
                   midi_cs ? midi_out : serial_out);
    endtask
    task automatic check_serial;
        serial_cs = 1;
        send(3, 8'h83); // DLAB
        send(0, 3); send(1, 0);
        receive(0, 3); receive(1, 0);
        send(3, 8'h03); // 8N1
        send(2, 8'h07); // enable and clear FIFOs
        repeat (32) tick();
        send(0, 8'h5a);
        repeat (1500) tick();
        receive(0, 8'h5a);
        serial_cs = 0;
        midi_cs = 1;
        send(1, 8'h3f); // MPU-401 UART mode
        receive(0, 8'hfe);
        send(0, 8'h31);
        repeat (1500) tick();
        receive(0, 8'h31);
        // MPU-401 has a fixed 8N1 format. Check the high bit as well so a
        // folded word-length setting cannot silently truncate MIDI status.
        send(0, 8'h90);
        repeat (1500) tick();
        receive(0, 8'h90);
        midi_cs = 0;
    endtask

    initial begin
        check_memories();
        reset = 0;
        repeat (16) tick();
        check_clock_dividers();
        check_serial();
        $display("ao486 memory, VGA, RTC, audio, joystick and UART tests passed");
        $finish;
    end
endmodule

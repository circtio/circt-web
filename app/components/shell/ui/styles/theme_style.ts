// Keep the existing selector values so stored workspaces and runner links
// can switch palettes without a settings migration.
export const SHELL_THEME_STYLE = String.raw`
  :root {
    --ui: Geist, system-ui, sans-serif;
    --mono: 'Geist Mono', ui-monospace, monospace;
    --primary: #1748d9;
    --primary-hover: #103dc2;
  }

  body.theme-shenzhen {
    color-scheme: dark;
    --bg-0: #0c1019;
    --bg-1: #141a26;
    --bg-2: #1e2635;
    --line: #303a4d;
    --border: #445169;
    --text: #edf1f8;
    --muted: #a2b0c4;
    --accent: #84aaff;
    --accent-bg: #1c3058;
    --hover: #293448;
    --live: #4adea0;
    --warn: #f4bc67;
    --danger: #ff8d93;
    --focus: #9bbaff;
  }

  body:not(.theme-shenzhen) {
    color-scheme: light;
    --bg-0: #f4f5f8;
    --bg-1: #fff;
    --bg-2: #eef2f8;
    --line: #d6dce6;
    --border: #bdc7d6;
    --text: #111624;
    --muted: #515e70;
    --accent: #1748d9;
    --accent-bg: #e7eeff;
    --hover: #e1e7f2;
    --live: #08794d;
    --warn: #9a5706;
    --danger: #c23043;
    --focus: #1748d9;
  }
`;

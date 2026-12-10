// @vitest-environment jsdom
// FR3: the component theme's semantic tokens map exactly to the DEMO-2 palette
// in app/globals.css - every colour resolves to a palette value (nothing
// outside it), and the radius, shadow and font stacks are unchanged. The root
// layout is rendered the way layout.test.ts does, so the assertion is about the
// stylesheet the layout actually carries.
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { render } from "@testing-library/react";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";

const h = vi.hoisted(() => ({
  cookieJar: new Map<string, string>(),
  redirects: [] as string[],
}));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = h.cookieJar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        h.cookieJar.set(name, value);
      },
      delete: (name: string) => {
        h.cookieJar.delete(name);
      },
      has: (name: string) => h.cookieJar.has(name),
    }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    h.redirects.push(url);
    throw new Error(`REDIRECT:${url}`);
  },
  usePathname: () => "/",
}));

import { closeDb } from "../lib/db";
import RootLayout from "../app/layout";
import HomePage from "../app/page";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-theme-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "theme.db");
});

beforeEach(() => {
  closeDb();
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
});

afterAll(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

// Read the custom properties straight from the stylesheet the layout imports,
// then resolve each `var(--token)` reference down to its final value.
function readTokens(): Map<string, string> {
  const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
  const tokens = new Map<string, string>();
  const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]+);/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css)) !== null) tokens.set(match[1], match[2].trim());
  return tokens;
}

function resolve(tokens: Map<string, string>, name: string, depth = 0): string {
  const value = tokens.get(name);
  if (value === undefined) return "";
  const ref = value.match(/^var\((--[a-zA-Z0-9-]+)\)/);
  if (ref && depth < 10) return resolve(tokens, ref[1], depth + 1);
  return value;
}

describe("the component theme maps to the DEMO-2 palette (FR3)", () => {
  it("the root layout renders carrying the theme stylesheet", async () => {
    render(
      await RootLayout({
        children: createElement(HomePage),
        params: Promise.resolve({}),
      }),
    );
  });

  it("each semantic token resolves to the palette value the legend fixes", () => {
    const tokens = readTokens();
    const expectResolves = (token: string, value: string) =>
      expect(resolve(tokens, `--${token}`), `--${token}`).toBe(value);

    expectResolves("background", "#faf7f2"); // cream
    expectResolves("foreground", "#26221f"); // ink
    expectResolves("card", "#ffffff"); // paper
    expectResolves("primary", "#b0763b"); // accent
    expectResolves("primary-foreground", "#ffffff"); // paper
    expectResolves("secondary", "#f3e7d8"); // accent-soft
    expectResolves("muted-foreground", "#5c554e"); // ink-soft
    expectResolves("border", "#e7e0d6"); // line
    expectResolves("input", "#e7e0d6"); // line
    expectResolves("ring", "#e7e0d6"); // line
    expectResolves("destructive", "#8c352b"); // err
    expectResolves("destructive-soft", "#f7e5e2"); // err, its soft
    expectResolves("success", "#3e7d4f"); // ok
    expectResolves("success-soft", "#e4f0e7"); // ok, its soft
    expectResolves("radius", "12px"); // unchanged
  });

  it("keeps the existing shadow and both font stacks", () => {
    const tokens = readTokens();
    expect(resolve(tokens, "--shadow")).toBe("0 1px 3px rgba(38, 34, 31, 0.08)");
    expect(resolve(tokens, "--font-display")).toContain("Georgia");
    expect(resolve(tokens, "--font-body")).toContain("-apple-system");
  });

  it("introduces no colour outside the palette in the theme", () => {
    const tokens = readTokens();
    const palette = new Set([
      "#faf7f2", // cream
      "#26221f", // ink
      "#5c554e", // ink-soft
      "#ffffff", // paper
      "#e7e0d6", // line
      "#b0763b", // accent
      "#f3e7d8", // accent-soft
      "#3e7d4f", // ok
      "#e4f0e7", // ok-soft
      "#8c352b", // err
      "#f7e5e2", // err-soft
      "#e5c2bb", // err-line
    ]);
    const colourTokens = [
      "background",
      "foreground",
      "card",
      "card-foreground",
      "popover",
      "popover-foreground",
      "primary",
      "primary-foreground",
      "secondary",
      "secondary-foreground",
      "muted",
      "muted-foreground",
      "accent",
      "accent-foreground",
      "destructive",
      "destructive-foreground",
      "destructive-soft",
      "success",
      "success-foreground",
      "success-soft",
      "border",
      "input",
      "ring",
    ];
    for (const token of colourTokens) {
      const resolved = resolve(tokens, `--${token}`);
      if (/^#[0-9a-f]{3,8}$/i.test(resolved)) {
        expect(
          palette.has(resolved.toLowerCase()),
          `--${token} resolves to ${resolved}, outside the palette`,
        ).toBe(true);
      }
    }
  });
});

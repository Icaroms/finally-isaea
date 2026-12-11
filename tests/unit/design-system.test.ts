import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

describe("GestorPrev Design System boundaries", () => {
  it("garante zero imports de Supabase/infra, zero CDNs externos e zero cookie/storage indevido", () => {
    const root = process.cwd();
    const uiFiles = [
      ...collectTsFiles(join(root, "src", "shared", "ui")),
      ...collectTsFiles(join(root, "src", "modules", "clientes", "components")),
    ];
    const pageFiles = [
      join(root, "src", "app", "layout.tsx"),
      join(root, "src", "app", "page.tsx"),
      join(root, "src", "app", "login", "page.tsx"),
      join(root, "src", "app", "mfa", "page.tsx"),
      join(root, "src", "app", "equipe", "page.tsx"),
      join(root, "src", "app", "clientes", "page.tsx"),
    ];

    for (const file of [...uiFiles, ...pageFiles]) {
      const content = readFileSync(file, "utf8");
      const normalized = file.replaceAll("\\", "/");
      expect(content).not.toContain("@supabase/");
      expect(content).not.toContain("@/infra/");
      expect(content).not.toMatch(/https?:\/\//i);
      expect(content).not.toContain("document.cookie");
      expect(content).not.toContain("sessionStorage");

      if (
        !normalized.endsWith("/src/shared/ui/theme.tsx") &&
        !normalized.endsWith("/src/app/layout.tsx")
      ) {
        expect(content).not.toContain("localStorage");
      }
    }
  });

  it("exibe identidade GestorPrev, preserva /casos intacta e usa apenas preferencia visual", () => {
    const root = process.cwd();
    const layout = readFileSync(join(root, "src", "app", "layout.tsx"), "utf8");
    const globals = readFileSync(join(root, "src", "app", "globals.css"), "utf8");
    const primitives = readFileSync(
      join(root, "src", "shared", "ui", "primitives.tsx"),
      "utf8"
    );
    const theme = readFileSync(
      join(root, "src", "shared", "ui", "theme.tsx"),
      "utf8"
    );
    const casosPage = readFileSync(
      join(root, "src", "app", "casos", "page.tsx"),
      "utf8"
    );

    expect(layout).toContain("GestorPrev");
    expect(globals).toContain(".dark .gp-themed");
    expect(primitives).toContain("GestorPrev");
    expect(theme).toContain("gestorprev_theme");
    expect(theme).not.toContain("token");
    expect(theme).not.toContain("password");
    expect(casosPage).not.toContain("gp-themed");
    expect(casosPage).not.toContain("AppShell");
  });
});

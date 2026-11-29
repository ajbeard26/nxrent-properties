/**
 * Regenerates the ITNX Care add-on package PDF.
 *
 *   npx tsx scripts/generate-itnx-care-pdf.ts
 */
import { mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { renderItnxCarePackagePdf } from "@/lib/itnx-care-pdf";

async function main() {
  const buffer = await renderItnxCarePackagePdf();
  const targets = [
    join(process.cwd(), "docs", "nxrent-itnx-add-on-package.pdf"),
    join(process.env.USERPROFILE || process.env.HOME || "", "Downloads", "nxrent-itnx-add-on-package.pdf"),
  ].filter((p) => p.replace(/\\/g, "/").split("/").filter(Boolean).length > 1);

  for (const path of targets) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, buffer);
    console.log(`Wrote ${path} (${buffer.length} bytes)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

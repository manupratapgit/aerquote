import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // sample vendor replies are read from disk by "Use sample reply" (server action)
  // pdfkit (memos, letters) reads its font metric files and standard fonts from node_modules at runtime; make sure Vercel ships them.
  outputFileTracingIncludes: { "/**": ["./data/demo/replies/**", "./node_modules/pdfkit/js/data/**", "./node_modules/pdfkit/js/standard-fonts/**"] },
  // a separate build folder lets `npm run build` run while `npm run dev` is using .next
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // pdfkit reads its font metric files from node_modules at runtime; bundling it breaks those paths.
  serverExternalPackages: ["pdfkit", "@react-pdf/renderer"],
  // vendor files are uploaded through a server action; the file limit itself (20 MB) is enforced in lib/ingest/precheck.ts
  experimental: { serverActions: { bodySizeLimit: "21mb" } },
};

export default nextConfig;

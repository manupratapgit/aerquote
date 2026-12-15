import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfkit reads its font metric files from node_modules at runtime; bundling it breaks those paths.
  serverExternalPackages: ["pdfkit"],
};

export default nextConfig;

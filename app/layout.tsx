import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import "./globals.css";
import { TopBar } from "@/components/shell/top-bar";
import { Footer } from "@/components/shell/footer";
import { AnalystFab } from "@/components/shell/analyst-fab";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });

export const metadata: Metadata = {
  title: "AerQuote",
  description: "Read every vendor reply, compare like for like, award with confidence.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={dmSans.variable}>
      <body className="min-h-screen font-sans antialiased">
        <TopBar />
        <main className="mx-auto max-w-[1440px] px-6 py-6">{children}</main>
        <Footer />
        <AnalystFab />
      </body>
    </html>
  );
}

import { TopBar } from "@/components/shell/top-bar";

/** Buyer workspace: top bar. Seller pages (/sell) use their own layout and never render this. */
export default function BuyerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-[1440px] px-6 py-6">{children}</main>
    </>
  );
}

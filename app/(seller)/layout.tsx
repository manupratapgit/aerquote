/** Seller pages: no buyer navigation, names or data. */
export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="flex h-topbar items-center border-b border-line bg-white px-6">
        <span className="text-xl font-bold tracking-tight text-ink">Aer<span className="text-brand">Sell</span></span>
        <span className="ml-3 text-xs text-muted">Answer buyer questions in your own format</span>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-8">{children}</main>
    </>
  );
}

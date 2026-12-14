import { Card } from "./card";

export function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <Card className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">{icon}</div>
      <div className="text-base font-semibold">{title}</div>
      <p className="max-w-md text-sm text-muted">{body}</p>
    </Card>
  );
}

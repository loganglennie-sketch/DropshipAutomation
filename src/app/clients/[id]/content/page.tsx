import { Suspense } from "react";
import ContentRoute from "./ContentRoute";

export default function ContentPage() {
  return (
    <Suspense fallback={<main className="w"><p className="sm" style={{ paddingTop: 40 }}>Loading…</p></main>}>
      <ContentRoute />
    </Suspense>
  );
}

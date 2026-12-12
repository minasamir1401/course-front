"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import TakeExamPlayer from "./TakeExamPlayer";

function RoutedExamPlayer() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  return <TakeExamPlayer id={id} isPreviewMode={params.get("preview") === "true"}
    subExamId={params.get("subExamId")} moduleId={params.get("moduleId")} />;
}

export default function TakeExamPage() {
  return <Suspense fallback={<div className="grid min-h-screen place-items-center bg-slate-50">
    <div className="h-16 w-16 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
  </div>}><RoutedExamPlayer /></Suspense>;
}

"use client";

import { useParams } from "next/navigation";
import ContentEditor from "@/components/ContentEditor";

export default function ContentRoute() {
  const { id } = useParams<{ id: string }>();
  return <ContentEditor clientId={id} />;
}

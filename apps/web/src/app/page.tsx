"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/session";

export default function Home() {
  const { state } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/login");
    else if (state.status !== "loading") router.replace("/journal");
  }, [state.status, router]);

  return <main className="shell" aria-busy="true" />;
}

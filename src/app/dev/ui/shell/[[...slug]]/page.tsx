import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ShellDemo } from "../shell-demo";

export const metadata: Metadata = { title: "App shell (dev)", robots: { index: false } };

/** Dev-only: the app shell with sample data. `?variant=teacher|student|admin|institute`. */
export default function ShellDemoPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense>
      <ShellDemo />
    </Suspense>
  );
}

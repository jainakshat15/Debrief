import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gallery } from "./_components/gallery";
import { DataSection } from "./sections/data-section";
import { DisplaySection } from "./sections/display-section";
import { FormsSection } from "./sections/forms-section";
import { LayoutSection } from "./sections/layout-section";
import { NavigationSection } from "./sections/navigation-section";
import { OverlaysSection } from "./sections/overlays-section";
import { ShellsSection } from "./sections/shells-section";
import { TokensSection } from "./sections/tokens-section";

export const metadata: Metadata = { title: "Design system (dev)", robots: { index: false } };

/** Dev-only gallery of every design-system component and state. */
export default function DesignSystemGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense>
      <Gallery>
        <TokensSection />
        <FormsSection />
        <DisplaySection />
        <LayoutSection />
        <OverlaysSection />
        <NavigationSection />
        <DataSection />
        <ShellsSection />
      </Gallery>
    </Suspense>
  );
}

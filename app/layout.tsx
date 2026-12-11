import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata: Metadata = {
  title: "Asset Ledger · Field Workspace",
  description: "A local field workspace prototype using synthetic demonstration assets.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>
    {/* It reads the address, so it sits in Suspense; pages with an ID in the address need that. */}
    <Suspense fallback={null}><SignOutButton /></Suspense>
    {children}
  </body></html>;
}

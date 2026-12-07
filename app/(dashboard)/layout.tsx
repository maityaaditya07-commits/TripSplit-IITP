import type { Metadata } from "next";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { ToastProvider } from "@/components/shared/toast-provider";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ToastProvider>
      <WorkspaceShell>{children}</WorkspaceShell>
    </ToastProvider>
  );
}

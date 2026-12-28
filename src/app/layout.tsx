import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/providers/ToastProvider";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { PwaRegister } from "@/components/providers/PwaRegister";

export const metadata: Metadata = {
  title: {
    default: "College Uniform Inventory & Sales Management System",
    template: "%s | UniformOps",
  },
  description:
    "Unified real-time College Uniform Inventory & Sales Management System with desktop Admin analytics and mobile-first Agent sales workflows.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/icon.svg",
    apple: "/icons/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "UniformOps",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#1E40AF",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans min-h-screen bg-slate-50 text-slate-900">
        <ToastProvider>
          <AuthProvider>
            <PwaRegister />
            {children}
          </AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}

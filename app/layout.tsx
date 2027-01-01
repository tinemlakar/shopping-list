import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: "Supershop — družinski nakupovalni seznam",
  description: "Nakupovalni seznam po trgovinah, zgodovina nakupov, predlogi agenta prek MCP in delo brez povezave.",
  applicationName: "Supershop",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Supershop" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#247a45" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="sl">
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}

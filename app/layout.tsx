import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Monitoring Penagihan Tunggakan PLN — PT DEI",
  description:
    "Sistem web pemantauan penagihan tunggakan PLN, kehadiran petugas lapangan, bukti eviden, dan pengesahan PT DEI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full`}
    >
      <body className="min-h-full bg-[#F4F6F9] text-[#0F172A] antialiased">
        {children}
        <Toaster position="top-right" />
      </body>
    </html>
  );
}

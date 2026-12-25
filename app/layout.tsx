import type {Metadata} from 'next';
import './globals.css';
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { PWAInstaller } from '@/components/pwa-installer';
import { ServiceWorkerRegistrar } from '@/components/service-worker-registrar';

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

import { defaultMetadata } from '@/lib/seo';

export const metadata = defaultMetadata;

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
      <body suppressHydrationWarning>
        <TooltipProvider>
          {children}
          <ServiceWorkerRegistrar />
          <PWAInstaller />
          <Toaster position="bottom-right" mobileOffset={{ bottom: 80 }} />
        </TooltipProvider>
      </body>
    </html>
  );
}

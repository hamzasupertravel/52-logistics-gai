import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { PublicMotionProvider } from '@/components/motion/PublicMotionProvider';
import { getPublicSocialLinks } from '@/lib/public/content';
import { isStaging } from '@/lib/env';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const socialLinks = await getPublicSocialLinks();

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={isStaging()} />
      <main id="main-content" className="flex-1">
        <PublicMotionProvider>{children}</PublicMotionProvider>
      </main>
      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}

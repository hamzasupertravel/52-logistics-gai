import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { PublicMotionProvider } from '@/components/motion/PublicMotionProvider';
import {
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { isStaging } from '@/lib/env';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [socialLinks, terminals, siteSettings] = await Promise.all([
    getPublicSocialLinks(),
    getPublicTerminals(),
    getPublicSiteSettings(),
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={isStaging()} />
      <main id="main-content" className="flex-1">
        <PublicMotionProvider>{children}</PublicMotionProvider>
      </main>
      <SiteFooter
        socialLinks={socialLinks}
        terminals={terminals}
        brandQualifierText={siteSettings.brandQualifier.text}
        brandQualifierVerified={siteSettings.brandQualifier.verified}
        isStaging={isStaging()}
      />
    </div>
  );
}

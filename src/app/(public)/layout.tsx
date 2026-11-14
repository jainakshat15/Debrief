import { PublicChrome } from '@/features/_platform/components/public/public-chrome';

export default function PublicLayout({ children }: LayoutProps<'/'>) {
  return <PublicChrome>{children}</PublicChrome>;
}

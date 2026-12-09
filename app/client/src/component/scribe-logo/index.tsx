import { useStyle } from './style';

export type ScribeLogoProps = {
  /** Pass '' when a surrounding control already names it. */
  alt?: string;
};

/**
 * The Scribe mark above a sign-in card, as Context shows its own: the same SVG
 * as the tab icon (the Mac app's mark on its off-white tile), so it reads on the
 * light and the dark theme alike.
 */
export const ScribeLogo = ({ alt = 'Scribe' }: ScribeLogoProps) => {
  const styles = useStyle();
  return <img src="/favicon.svg" alt={alt} className={styles.logo} />;
};

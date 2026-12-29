import { useSyncExternalStore } from 'react';
import { toast } from '../lib/eggs';
import { useFeature } from '../lib/features';
import { tr } from '../lib/i18n';
import type { NightPicture as Picture } from '../lib/picture';
import { pref, setPrefs, subscribePrefs, type Prefs } from '../lib/prefs';
import { ImagePlus } from './icons';
import { Link } from './Link';
import { headerAction } from './PageHeader';

/* A night in the journal saved as a picture (lib/picture.ts): the way to its
   page from the session's (pages/Picture.tsx), what's kept of how it should
   look, and the saving and sharing of the file.

   A phone shares a file only straight from a tap, so the page draws it
   ahead; if the phone won't share it, it's saved instead. */

/** Whether pictures are on (Settings, Features). */
export const usePictures = () => useFeature('picture');

/* What's on the picture, and its colours: chosen on its page or in
   Settings, Features, and kept with the other settings (lib/prefs.ts). Everything is on until turned off; the colours
   follow the app unless set. */
export const PICTURE_PARTS = ['title', 'chart', 'structures', 'doses', 'times', 'mixes', 'rating'] as const;
export type PicturePart = (typeof PICTURE_PARTS)[number];
export type PictureTheme = 'app' | 'light' | 'dark';
export interface PictureLook {
    off: PicturePart[];
    theme: PictureTheme;
}
// The same object until one of them changes: what is drawn ahead goes by it.
let look: PictureLook = { off: [], theme: 'app' };
function readLook(): PictureLook {
    const off = PICTURE_PARTS.filter(k => !pref(`picture.${k}`));
    const theme = pref('picture.theme');
    if (theme !== look.theme || off.join() !== look.off.join()) look = { off, theme };
    return look;
}
export function setPictureLook(next: Partial<PictureLook>) {
    const chosen: Partial<Prefs> = { 'picture.theme': next.theme };
    if (next.off) for (const k of PICTURE_PARTS) chosen[`picture.${k}`] = !next.off.includes(k);
    setPrefs(chosen);
}
export const usePictureLook = () => useSyncExternalStore(subscribePrefs, readLook);

/** A picture with what's turned off taken out, in the colours chosen. */
export function withLook(p: Picture, l: PictureLook): Picture {
    const off = new Set(l.off);
    return {
        ...p,
        title: off.has('title') ? undefined : p.title,
        chart: !off.has('chart'),
        structures: !off.has('structures'),
        amounts: !off.has('doses'),
        words: off.has('times') ? undefined : p.words,
        pairs: off.has('mixes') ? undefined : p.pairs,
        rating: off.has('rating') ? undefined : p.rating,
        theme: l.theme === 'app' ? p.theme : l.theme,
    };
}

/** The picture as the file it's saved as. */
export async function pictureFile(picture: Picture): Promise<File> {
    const { draw } = await import('../lib/picture');
    const blob = await draw(picture);
    return new File([blob], `${picture.file}.png`, { type: 'image/png' });
}
export function save(file: File) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    toast(tr('Image saved.'));
}

/** Whether this device's share sheet takes pictures. Asked with a file made
 *  up for it: the answer goes by its kind, and is wanted before there's one. */
export function sharesPictures(): boolean {
    try {
        return !!navigator.canShare?.({ files: [new File(['.'], 'night.png', { type: 'image/png' })] });
    } catch {
        return false;
    }
}

/** Opens the share sheet with it, called straight from the tap: a phone
 *  shares a file only then. */
export async function sharePicture(file: File) {
    try {
        await navigator.share({ files: [file] });
    } catch (e) {
        // Closed again, or still open from the tap before. Refused for any
        // other reason, the picture is saved instead.
        if (!['AbortError', 'InvalidStateError'].includes((e as Error).name)) save(file);
    }
}

/** The way from a session's page to the picture of it. */
export function PictureLink({ session }: { session: string }) {
    return (
        <Link
            to={{ page: 'journal', session, picture: true }}
            className={`${headerAction} tap-target no-underline max-sm:w-9 max-sm:justify-center max-sm:px-0`}
            aria-label={tr('Save as image')}
        >
            <ImagePlus size={18} />
            <span className="max-sm:hidden">{tr('Save as image')}</span>
        </Link>
    );
}

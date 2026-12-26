export type Art = Record<string, string>;

export interface SpriteSource {
  sheet: string;
  frames: string;
  drawing?: string;
}

export const folders: Record<string, Art> = {
  backgrounds: {
    'christmas.png': 'static/Xmas_3.png',
    'doodle-sheet.png': 'static/tag.png',
    'halloween-mascots.png': 'static/Hallo_2025_noBG.png',
  },
  characters: {
    'gie-chan-1.webp': 'static/gc1.webp',
    'gie-chan-2.webp': 'static/gc2.webp',
    'jig-chan-1.webp': 'static/jc1.webp',
    'jig-chan-2.webp': 'static/jc2.webp',
  },
  cursors: {
    'cake.png': 'static/cake.png',
    'moth.gif': 'static/bugcursor.gif',
  },
  emotes: {
    'anfdevil.webp': 'static/anfdevil.webp',
    'bienkangry.webp': 'static/bienkangry.webp',
    'gie-chan-confused.webp': 'static/giewat.webp',
    'gie-chan-crying.webp': 'static/gieCry.webp',
    'gie-chan-explosion.webp': 'static/gieboom.webp',
    'gie-chan-facepalm.webp': 'static/giefacepalm.webp',
    'gie-chan-heart-eyes.webp': 'static/gielove.webp',
    'gie-chan-kiss.webp': 'static/gieKiss.webp',
    'gie-chan-smug.webp': 'static/gieSmug.webp',
    'gie-chan-starry-eyes.webp': 'static/giewow.webp',
    'gie-chan-sunglasses.webp': 'static/gieCool.webp',
    'gie-chan-xdxd.webp': 'static/xdxd.webp',
    'jig-chan-blowing-kiss.webp': 'static/jigkiss.webp',
    'jig-chan-cat-ears.webp': 'static/jigEars.webp',
    'jig-chan-collapsed.webp': 'static/Jigdead.webp',
    'jig-chan-gg.webp': 'static/gg.webp',
    'jig-chan-happy.webp': 'static/jighappy.webp',
    'jig-chan-hi.webp': 'static/Jighi.webp',
    'jig-chan-next-jig.webp': 'static/next.webp',
    'jig-chan-peeking.webp': 'static/jiglook.webp',
    'jig-chan-screaming.webp': 'static/jigaa.webp',
    'jig-chan-shocked.webp': 'static/jigShock.webp',
    'jig-chan-sleeping.webp': 'static/jigSleep.webp',
    'jig-chan-starry-eyes.webp': 'static/jigWow.webp',
    'jig-chan-wink-heart.webp': 'static/jigHeart.webp',
    'lisapls.webp': 'static/lisapls.webp',
    'mangel.webp': 'static/mangel.webp',
    'nanothumbsdown.webp': 'static/nanothimbsdown.webp',
    'pupcry.webp': 'static/pupcry.webp',
    'tojthumbsup.webp': 'static/tojthumbsup.webp',
    'vheehee.webp': 'static/vheehee.webp',
  },
  'post-game': {
    'bronze-statue.png': 'static/bronzestatue.png',
    'silver-statue.png': 'static/silverstatue.png',
    'gold-statue.png': 'static/goldstatue.png',
    'deadweight-award.gif': 'static/cry.gif',
    'jig-chan-favorite-award.gif': 'static/kiss.gif',
    'sparkle.gif': 'static/sparkle.gif',
  },
  'scratch-card': {
    'eraser-brush.png': 'src/lib/assets/scratch-card/eraser.png',
    'gie-chan-footer.png': 'src/lib/assets/scratch-card/gie-chan-footer.png',
    'gold-piece-still.png': 'src/lib/assets/scratch-card/Gold_Jig_Piece.png',
    'gold-piece-win.gif': 'src/lib/assets/scratch-card/Gold_Jig_Piece_win.gif',
    'jig-chan-footer.png': 'src/lib/assets/scratch-card/jig-chan-footer.png',
    'jig-chan-lose.gif': 'src/lib/assets/scratch-card/Jig_chan_Lose.gif',
    'jig-chan-still.png': 'src/lib/assets/scratch-card/Jig_chan_still.png',
    'jig-chan-win.gif': 'src/lib/assets/scratch-card/Jig_chan_Winl.gif',
    'emoji-lose.gif': 'src/lib/assets/scratch-card/Emoji_Lose.gif',
    'emoji-still.png': 'src/lib/assets/scratch-card/Emoji_Still.png',
    'emoji-win.gif': 'src/lib/assets/scratch-card/Emoji_Win.gif',
    'reward-sprites.png': 'src/lib/assets/scratch-card/reward-sprites.png',
  },
  sprites: {
    'emoji-faces.png': 'src/room/kao3.png',
  },
  ui: {
    'christmas-event-banner.png': 'static/Christmas_2.png',
    'vinyl-record.png': 'static/record.png',
  },
};

export const sprites: Record<string, SpriteSource> = {
  bugs: { sheet: 'src/room/bug-ss.png', frames: 'src/room/bug-anim.bin' },
  chuu: { sheet: 'src/room/chuu-ss.png', frames: 'src/room/chuu-anim.bin' },
  lick: { sheet: 'src/room/lick-ss.png', frames: 'src/room/lick-anim.bin' },
  'hands-and-hearts': {
    sheet: 'src/room/extras-ss.png',
    frames: 'src/room/extras-anim.bin',
    drawing: 'src/room/extras.aseprite',
  },
  'jig-chan-avatar': {
    sheet: 'src/room/jiggie-ss.png',
    frames: 'src/room/jiggie-anim.bin',
    drawing: 'src/room/jiggie.aseprite',
  },
};

export const smallPictures: Record<string, { drawing: string; frame: number }> = {
  'chuu.png': { drawing: 'src/room/chuu.aseprite', frame: 2 },
  'lick.png': { drawing: 'src/room/lick.aseprite', frame: 3 },
};

export const sounds: Art = {
  'pieces-join.webm': 'src/lib/assets/click.webm',
  'group-lock.webm': 'src/lib/assets/lock.webm',
  'chat-message.webm': 'src/lib/assets/chat.webm',
  'puzzle-complete.webm': 'src/lib/assets/complete.webm',
  'cat-meow.webm': 'src/lib/assets/meow.webm',
  'arsene.webm': 'src/lib/assets/arsene.webm',
};

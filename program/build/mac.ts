/** The two pictures by which macOS calls 128 and 512 pixels. */
export function icnsOf(small: Buffer, large: Buffer): Buffer {
  const parts = Object.entries({ ic07: small, ic09: large }).map(([kind, picture]) => chunk(kind, picture));

  return chunk('icns', Buffer.concat(parts));
}

function chunk(kind: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);

  head.write(kind, 'latin1');
  head.writeUInt32BE(head.length + body.length, 4);

  return Buffer.concat([head, body]);
}

/** An agent has no place in the Dock: the windows are those of the browser. */
export function infoOf(version: string): string {
  const facts = {
    CFBundleIdentifier: 'rejiggie.rereaggie',
    CFBundleName: 'Re:reaggie',
    CFBundleDisplayName: 'Re:reaggie',
    CFBundleExecutable: 'Rereaggie',
    CFBundleIconFile: 'icon',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
  };

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${Object.entries(facts)
  .map(([key, value]) => `  <key>${key}</key><string>${value}</string>`)
  .join('\n')}
  <key>LSUIElement</key><true/>
</dict>
</plist>
`;
}

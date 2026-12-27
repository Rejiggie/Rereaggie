import { installLinks } from '../../app/install/install-links';
import { hearOffer } from '../../app/install/offer';

describe('installing the page as an app', () => {
  let view: EventTarget;
  let asked: number;

  const offers = () => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => Promise.resolve(++asked),
    });

    view.dispatchEvent(event);

    return event;
  };

  beforeEach(() => {
    asked = 0;
    view = new EventTarget();
    hearOffer(view);
    view.dispatchEvent(new Event('appinstalled'));
  });

  it('is not there until the browser offers it', () => {
    expect(installLinks()).toEqual([]);
  });

  it("keeps the browser's own question back, and asks it on a press, once", () => {
    expect(offers().defaultPrevented).toBe(true);
    expect(asked).toBe(0);

    const [link] = installLinks();

    expect(link.label).toBe('Install as an app');
    link.act?.();

    expect(asked).toBe(1);
    expect(installLinks()).toEqual([]);
  });

  it('is gone once the page is installed in another way', () => {
    offers();
    view.dispatchEvent(new Event('appinstalled'));

    expect(installLinks()).toEqual([]);
  });
});

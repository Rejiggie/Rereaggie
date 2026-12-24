export class Allowance {
  private _left: number;
  private _at = 0;

  constructor(
    private readonly _perSecond: number,
    private readonly _most: number,
  ) {
    this._left = _most;
  }

  take(cost = 1): boolean {
    const now = Date.now();

    this._left = Math.min(this._most, this._left + ((now - this._at) / 1000) * this._perSecond);
    this._at = now;

    if (this._left < cost) return false;

    this._left -= cost;

    return true;
  }
}

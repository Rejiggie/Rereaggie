export class ReaggieRandom {
  constructor(public state: number) {}

  next(): number {
    const n = 1e4 * Math.sin(this.state);

    this.state += 1;

    return n - Math.floor(n);
  }

  nextInterval(min: number, max: number): number {
    return min + ((this.next() + this.next() + this.next() + this.next()) / 4) * (max - min);
  }
}

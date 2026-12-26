import type { Input } from '../player/input';
import type { Train, Trains } from '../trains/trains';
import { km, rs, type Wallet } from './wallet';

/** Driving the coastal line train: power and brakes are yours, the stations are not. */
export class TrainJob {
  train: Train | null = null;
  private takings = 0;
  private served = 0;
  private doors = 0;
  private aboard = 0;
  private legT = 0;
  private par = 0;
  private off = 0;

  constructor(private trains: Trains, private wallet: Wallet, private ding: () => void) {}

  begin(t: Train) {
    this.trains.drive(t);
    this.train = t; this.takings = this.served = 0; this.doors = 3; this.off = 0; this.aboard = 40 + Math.floor(Math.random() * 60);
    this.leg();
    this.wallet.toast(`You have the train. Next station: ${this.trains.nextStopName(t)}. W for power, S to brake, and stop with the front at the mark.`, 7);
  }
  private leg() {
    const t = this.train!, q = this.trains.stops[t.route][t.next];
    this.legT = 0;
    this.par = q ? (q.s - t.s) / 10.5 + 32 : 0;
  }
  end(msg: string) {
    if (!this.train) return;
    this.trains.release(this.train);
    this.train = null;
    this.wallet.toast(`${msg} You earned ${rs(this.takings)} from ${this.served} station${this.served === 1 ? '' : 's'}.`, 7);
  }

  update(dt: number, input: Input) {
    const t = this.train;
    if (!t) return;
    const { f } = input.axis(), c = this.trains.control, q = this.trains.stops[t.route][t.next];
    c.f = this.doors > 0 ? -1 : f; c.brake = input.isDown('Space');
    if (this.doors > 0) {
      this.doors -= dt;
      this.wallet.panel(t.stopName || 'Ready to leave', `Doors open · ${Math.ceil(this.doors)} s · ${this.aboard} aboard`);
      if (this.doors <= 0) { this.ding(); if (!q) { this.end('End of the line.'); return; } this.wallet.toast(`Doors closed. Next: ${q.name}.`); this.leg(); }
      return;
    }
    this.legT += dt;
    if (!q) { this.end('End of the line.'); return; }
    const d = q.s - t.s;
    if (this.trains.held) this.off = 1.5; else this.off -= dt;
    if (Math.abs(d) < 14 && t.speed < 0.15) {
      const near = Math.max(0, 1 - Math.abs(d) / 14), pay = 300 + Math.round(near * 30) * 10 + (this.legT < this.par ? 150 : 0), out = Math.floor(this.aboard * (0.2 + Math.random() * 0.4));
      this.aboard += Math.floor(15 + Math.random() * 45) - out;
      this.takings += pay; this.served++;
      this.wallet.earn(pay);
      this.wallet.toast(`${q.name}: ${Math.abs(d) < 2 ? 'a perfect stop' : `${Math.abs(d).toFixed(0)} m off the mark`}. ${rs(pay)}${this.legT < this.par ? ', on time' : ', late'}.`);
      t.stopName = q.name; t.next++;
      this.doors = 9;
      this.ding();
      return;
    }
    if (d < -25) {
      this.wallet.toast(`You ran past ${q.name}. No pay for that one.`);
      t.next++;
      this.leg();
      return;
    }
    const brake = t.speed > 3 && d > 0 && (t.speed * t.speed) / 1.9 > d - 12, left = this.par - this.legT;
    this.wallet.panel(`Next: ${q.name}`, this.off > 0 ? 'Something is on the line: emergency brake' : `${d < 0 ? `${Math.round(-d)} m too far` : d < 120 ? `${Math.round(d)} m to the mark` : km(d)}${brake ? ' · BRAKE NOW' : d < 14 && t.speed < 2 ? ' · stop here' : ''} · ${left > 0 ? `on time ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : 'late'}`);
  }
}

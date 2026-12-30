/**
 * Estimates the server clock from pings. The fastest recent round trip is the
 * one least distorted by queueing, so that sample sets the offset.
 */
export class ServerClock {
  private samples: { rtt: number; offset: number }[] = [];
  private offset = 0;
  rtt: number | null = null;

  add(sentAt: number, serverTime: number, receivedAt: number): void {
    const rtt = receivedAt - sentAt;
    this.samples = [...this.samples, { rtt, offset: serverTime + rtt / 2 - receivedAt }].slice(-10);
    this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    this.rtt = this.rtt === null ? rtt : this.rtt * 0.7 + rtt * 0.3;
  }
  now(): number { return Date.now() + this.offset; }
}

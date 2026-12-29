/** Rolling byte and message counters for metrics and the admin overview. */
export class Traffic {
  bytesSent = 0;
  bytesReceived = 0;
  messagesReceived = 0;
  rejected = 0;
  sentPerSecond = 0;
  receivedPerSecond = 0;
  private lastSent = 0;
  private lastReceived = 0;

  sent(bytes: number): void {
    this.bytesSent += bytes;
  }

  received(bytes: number): void {
    this.bytesReceived += bytes;
    this.messagesReceived += 1;
  }

  reject(): void {
    this.rejected += 1;
  }

  sample(seconds: number): void {
    this.sentPerSecond = Math.round((this.bytesSent - this.lastSent) / seconds);
    this.receivedPerSecond = Math.round((this.bytesReceived - this.lastReceived) / seconds);
    this.lastSent = this.bytesSent;
    this.lastReceived = this.bytesReceived;
  }
}

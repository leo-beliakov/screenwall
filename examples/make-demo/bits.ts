/** Packs numbers into bytes least significant bit first, the bit order of GIF's LZW codes and of lossless WebP. */
export class LsbFirstBitWriter {
  private readonly bytes: number[] = [];
  private currentByte = 0;
  private bitsInCurrentByte = 0;

  /** Appends the lowest `bitCount` bits of `value`, lowest bit first. */
  writeBits(value: number, bitCount: number): void {
    for (let bitIndex = 0; bitIndex < bitCount; bitIndex++) {
      const bit = (value >> bitIndex) & 1;
      this.currentByte |= bit << this.bitsInCurrentByte;
      this.bitsInCurrentByte++;
      if (this.bitsInCurrentByte === 8) this.finishCurrentByte();
    }
  }

  /** Returns everything written so far, the last byte padded with zero bits. */
  toBytes(): Uint8Array {
    const hasUnfinishedByte = this.bitsInCurrentByte > 0;
    const allBytes = hasUnfinishedByte ? [...this.bytes, this.currentByte] : this.bytes;
    return Uint8Array.from(allBytes);
  }

  private finishCurrentByte(): void {
    this.bytes.push(this.currentByte);
    this.currentByte = 0;
    this.bitsInCurrentByte = 0;
  }
}

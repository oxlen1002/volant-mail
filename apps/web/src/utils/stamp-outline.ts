export interface StampOutlineOptions {
  width: number;
  height: number;
  /** 每条边上的齿孔数量 */
  columns: number;
  rows: number;
  holeRadius: number;
}

/**
 * 生成带齿孔的邮票轮廓。
 * 齿孔位于每个齿距的中点，两枚邮票紧挨着摆放时，半圆恰好拼成完整的圆孔，整版邮票因此不需要额外绘制。
 */
export function createStampOutline({ width, height, columns, rows, holeRadius }: StampOutlineOptions): string {
  const stepX = width / columns;
  const stepY = height / rows;
  const arc = `A${holeRadius} ${holeRadius} 0 0 0`;
  const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);
  const round = (value: number): number => Math.round(value * 100) / 100;

  const top = range(columns).map((index) => {
    const center = (index + 0.5) * stepX;
    return `H${round(center - holeRadius)}${arc} ${round(center + holeRadius)} 0`;
  });
  const right = range(rows).map((index) => {
    const center = (index + 0.5) * stepY;
    return `V${round(center - holeRadius)}${arc} ${width} ${round(center + holeRadius)}`;
  });
  const bottom = range(columns).map((index) => {
    const center = width - (index + 0.5) * stepX;
    return `H${round(center + holeRadius)}${arc} ${round(center - holeRadius)} ${height}`;
  });
  const left = range(rows).map((index) => {
    const center = height - (index + 0.5) * stepY;
    return `V${round(center + holeRadius)}${arc} 0 ${round(center - holeRadius)}`;
  });
  return `M0 0${top.join('')}H${width}${right.join('')}V${height}${bottom.join('')}H0${left.join('')}Z`;
}

// The logo is drawn on a square of 200.

type Shape = { d: string; color: string; width?: number };

export const Line = ({ d, color, width }: Required<Shape>) => (
  <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
);

/** `width` rounds the corners. */
export const Area = ({ d, color, width = 0 }: Shape) => (
  <path d={d} fill={color} stroke={color} strokeWidth={width} strokeLinejoin="round" />
);

export const Oval = ({
  x,
  y,
  rx,
  ry,
  color,
}: {
  x: number;
  y: number;
  rx: number;
  ry: number;
  color: string;
}) => <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={color} />;

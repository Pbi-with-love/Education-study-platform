import { MathUtils, Matrix4 } from 'three';
import type { HallLabelEntry } from './effects';
import type { HallPlaces } from './types';

export function tableSignEntries(
  places: HallPlaces,
  titles: Record<string, string | null>,
): HallLabelEntry[] {
  const [width, height, z, tilt = 0, offset = 0.032] = places.signBoard;
  return Object.entries(places.signs).flatMap(([anchor, [x, y, yaw]]) => {
    const text = titles[anchor]?.trim();
    if (!text) return [];
    return [0, Math.PI].map((turn) => ({
      text,
      width: width * 0.94,
      height,
      matrix: new Matrix4().makeRotationY(MathUtils.degToRad(yaw) + turn)
        .setPosition(x, z, -y)
        .multiply(new Matrix4().makeRotationX(-tilt))
        .multiply(new Matrix4().makeTranslation(0, 0, offset)),
    }));
  });
}

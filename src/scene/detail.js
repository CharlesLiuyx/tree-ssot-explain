// 只在持续掉帧的运动期切换细分级别。各档复用实例属性和矩阵,几何只创建一次。
// 同一处细节靠近镜头时使用更密的几何,静止后恢复原始精度。
const variants = [];
let current = 0;

export function addDetailLevels(mesh, reduced, minimum) {
  const original = mesh.geometry;
  for (const geo of [reduced, minimum]) {
    for (const [name, attr] of Object.entries(original.attributes))
      if (attr.isInstancedBufferAttribute) geo.setAttribute(name, attr);
  }
  variants.push({ mesh, geometries: [original, reduced, minimum] });
}

export function updateDetail(level, distance) {
  const detail = Math.min(distance < 45 ? 1 : 2, level);
  if (detail === current) return detail;
  current = detail;
  for (const { mesh, geometries } of variants) mesh.geometry = geometries[detail];
  return detail;
}

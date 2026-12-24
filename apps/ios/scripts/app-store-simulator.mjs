// Which simulator App Store graphics are shot on.

/**
 * The simulator to shoot on: the storefront's named device when this Xcode
 * has it, otherwise the newest iPhone Pro Max, the 6.9-inch class App Store
 * sizes come from. Each Xcode release renames the newest device, so an exact
 * name alone breaks on every Xcode move; the captured size is still checked
 * against the storefront after every shot.
 */
export function pickSimulator(devices, name) {
  const available = Object.entries(devices)
    .filter(([runtime]) => runtime.includes('SimRuntime.iOS'))
    .flatMap(([, list]) => list.filter(device => device.isAvailable));
  const exact = available.find(device => device.name === name);
  if (exact) return { udid: exact.udid, name: exact.name };
  const proMax = available
    .map(device => ({
      device,
      generation: Number(/^iPhone (\d+) Pro Max$/.exec(device.name)?.[1]),
    }))
    .filter(({ generation }) => Number.isFinite(generation))
    .sort((a, b) => b.generation - a.generation)[0]?.device;
  if (proMax) return { udid: proMax.udid, name: proMax.name };
  throw new Error(
    `No available "${name}" or other iPhone Pro Max simulator; App Store sizes need the 6.9-inch class`
  );
}

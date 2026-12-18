// boundary: Elyx applies the render root of the package.json nearest a code
// module. @jovie/ui has no Elyx root (its styles compile in apps/web), so the
// canvas places its primitives through this apps/web module, which picks up
// ElyxRoot's compiled CSS and dark scope.
export { Badge, Button } from '@jovie/ui';

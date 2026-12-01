import { isRemotePath } from '@astrojs/internal-helpers/path';
import { isRemoteAllowed as isRemoteAllowedByConfig } from '@astrojs/internal-helpers/remote';
import type { AstroConfig } from 'astro';

export function isRemoteAllowed(
	src: string,
	{
		domains = [],
		remotePatterns = [],
	}: Partial<Pick<AstroConfig['image'], 'domains' | 'remotePatterns'>>,
): boolean {
	return isRemotePath(src) && isRemoteAllowedByConfig(src, { domains, remotePatterns });
}

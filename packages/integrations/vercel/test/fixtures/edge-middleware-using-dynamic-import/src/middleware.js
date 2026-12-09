/**
 * @type {import("astro").MiddlewareResponseHandler}
 */
export const onRequest = async (context, next) => {
	// Dynamic import
	const {astro} = await import("astro")

	const response = await next();
	return response;
};

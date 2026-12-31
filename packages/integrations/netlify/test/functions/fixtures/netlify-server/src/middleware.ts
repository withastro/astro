import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware((context, next) => {
	context.locals.fromMiddleware = 'yes';
	return next();
});

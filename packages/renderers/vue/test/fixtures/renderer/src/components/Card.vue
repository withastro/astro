<!-- `renderSlot` reads the rendering instance of the Vue runtime that renders this component. -->
<script>
import { h, renderSlot } from 'vue';

export default {
	render() {
		return h('section', [renderSlot(this.$slots, 'default')]);
	},
};
</script>

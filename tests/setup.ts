/**
 * The DOM helpers Obsidian adds to elements (createEl, createDiv, setText, …),
 * so code under test can run in jsdom.
 */

interface Info {
	cls?: string | string[];
	text?: string | DocumentFragment;
	attr?: Record<string, string | number | boolean | null>;
	title?: string;
	href?: string;
	type?: string;
	value?: string;
	placeholder?: string;
}

function applyInfo(el: HTMLElement, o?: Info | string): void {
	if (o === undefined) return;
	if (typeof o === 'string') {
		el.className = o;
		return;
	}
	if (o.cls) el.classList.add(...(Array.isArray(o.cls) ? o.cls : o.cls.split(' ')).filter(Boolean));
	if (o.text !== undefined) {
		if (typeof o.text === 'string') el.textContent = o.text;
		else el.appendChild(o.text);
	}
	if (o.title !== undefined) el.title = o.title;
	if (o.href !== undefined) el.setAttribute('href', o.href);
	if (o.type !== undefined) el.setAttribute('type', o.type);
	if (o.value !== undefined) el.setAttribute('value', o.value);
	if (o.placeholder !== undefined) el.setAttribute('placeholder', o.placeholder);
	for (const [key, value] of Object.entries(o.attr ?? {})) {
		if (value === null || value === false) continue;
		el.setAttribute(key, value === true ? '' : String(value));
	}
}

function make<K extends keyof HTMLElementTagNameMap>(
	parent: Node | null,
	tag: K,
	o?: Info | string,
	callback?: (el: HTMLElementTagNameMap[K]) => void,
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	applyInfo(el, o);
	parent?.appendChild(el);
	callback?.(el);
	return el;
}

const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const nodeProto = Node.prototype as unknown as Record<string, unknown>;

proto.createEl = function (this: HTMLElement, tag: keyof HTMLElementTagNameMap, o?: Info | string, cb?: (el: HTMLElement) => void) {
	return make(this, tag, o, cb);
};
proto.createDiv = function (this: HTMLElement, o?: Info | string, cb?: (el: HTMLElement) => void) {
	return make(this, 'div', o, cb);
};
proto.createSpan = function (this: HTMLElement, o?: Info | string, cb?: (el: HTMLElement) => void) {
	return make(this, 'span', o, cb);
};
nodeProto.empty = function (this: Node) {
	while (this.firstChild) this.removeChild(this.firstChild);
};
nodeProto.appendText = function (this: Node, text: string) {
	this.appendChild(document.createTextNode(text));
};
proto.setText = function (this: HTMLElement, text: string) {
	this.textContent = text;
};
proto.addClass = function (this: HTMLElement, ...classes: string[]) {
	this.classList.add(...classes);
};
proto.removeClass = function (this: HTMLElement, ...classes: string[]) {
	this.classList.remove(...classes);
};
proto.toggleClass = function (this: HTMLElement, cls: string, value: boolean) {
	this.classList.toggle(cls, value);
};
proto.setAttr = function (this: HTMLElement, name: string, value: string | number | boolean | null) {
	if (value === null) this.removeAttribute(name);
	else this.setAttribute(name, String(value));
};
proto.show = function (this: HTMLElement) {
	this.style.display = '';
};
proto.hide = function (this: HTMLElement) {
	this.style.display = 'none';
};

const g = globalThis as unknown as Record<string, unknown>;
g.createEl = (tag: keyof HTMLElementTagNameMap, o?: Info | string, cb?: (el: HTMLElement) => void) => make(null, tag, o, cb);
g.createDiv = (o?: Info | string, cb?: (el: HTMLElement) => void) => make(null, 'div', o, cb);
g.createSpan = (o?: Info | string, cb?: (el: HTMLElement) => void) => make(null, 'span', o, cb);

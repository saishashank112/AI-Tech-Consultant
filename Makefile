.PHONY: dev brain sow inbox frontend
dev:
	node dev.mjs
brain sow inbox frontend:
	node dev.mjs $@

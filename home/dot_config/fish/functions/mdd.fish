function mdd --wraps=mdd --description "Run mdd with MDDOG_SCALE=1 workaround"
	if not set -q MDDOG_SCALE
		MDDOG_SCALE=1 command mdd $argv
	else
		command mdd $argv
	end
end

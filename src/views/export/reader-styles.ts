import scroll from "./reader-scroll.css?raw";
import tokens from "../../shared/tokens.css?raw";
import base from "./reader.css?raw";
import controls from "./reader-controls.css?raw";
import messages from "./reader-messages.css?raw";
import components from "./components.css?raw";

export const readerStyles = [tokens, controls, messages, base, components, scroll].join("\n");

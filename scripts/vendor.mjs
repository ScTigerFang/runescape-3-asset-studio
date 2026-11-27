import * as three from "three";
import * as orbit from "three/examples/jsm/controls/OrbitControls.js";
import * as gltf from "three/examples/jsm/exporters/GLTFExporter.js";
import * as stl from "three/examples/jsm/exporters/STLExporter.js";
import * as autobind from "autobind-decorator";
import * as classnames from "classnames";
import * as cmdts from "cmd-ts";
import * as commentJson from "comment-json";
import * as idb from "idb-keyval";
import * as pretty from "json-stringify-pretty-compact";
import * as lzma from "lzma/src/lzma_worker.js";
import * as react from "react";
import * as reactDom from "react-dom/client";
import * as jsx from "react/jsx-runtime";
import * as buffer from "buffer";
import * as processBrowser from "process/browser.js";
import * as zlib from "browserify-zlib";
import * as util from "util";
import * as stream from "stream-browserify";
import * as assert from "assert";
import * as path from "path-browserify";

export const modules = {
  three, "three/examples/jsm/controls/OrbitControls.js": orbit,
  "three/examples/jsm/exporters/GLTFExporter.js": gltf,
  "three/examples/jsm/exporters/STLExporter.js": stl,
  "autobind-decorator": autobind, classnames, "cmd-ts": cmdts,
  "comment-json": commentJson, "idb-keyval": idb,
  "json-stringify-pretty-compact": pretty, "lzma/src/lzma_worker.js": lzma,
  react, "react-dom/client": reactDom, "react/jsx-runtime": jsx,
  buffer, process: processBrowser, zlib, util, stream, assert, path
};

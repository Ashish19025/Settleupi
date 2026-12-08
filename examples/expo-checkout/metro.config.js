const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.resolve(__dirname, '../..');
const config = getDefaultConfig(__dirname);

// Use the local monorepo source of @settleupi/* instead of copies in node_modules.
config.watchFolders = [path.join(root, 'packages/core'), path.join(root, 'packages/react-native')];
config.resolver.extraNodeModules = {
  '@settleupi/core': path.join(root, 'packages/core'),
  '@settleupi/react-native': path.join(root, 'packages/react-native'),
};
// Keep a single copy of react / react-native / react-native-svg (the app's).
config.resolver.disableHierarchicalLookup = false;
config.resolver.blockList = [
  new RegExp(
    `${root.replace(/[\\/]/g, '[\\\\/]')}[\\\\/]node_modules[\\\\/](react|react-native|react-native-svg)[\\\\/].*`,
  ),
];

module.exports = config;

module.exports = {
    dependency: {
        platforms: {
            android: {
                packageImportPath: 'import com.intentscanner.IntentScannerPackage;',
                packageInstance: 'new IntentScannerPackage()',
            },
            ios: null,
        },
    },
};

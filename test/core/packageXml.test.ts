import { expect } from 'chai';
import { buildPackageXml } from '../../src/core/packageXml.js';
import { ChangedComponent } from '../../src/core/deltaScanner.js';

describe('buildPackageXml', () => {
  it('groups members by type, sorts, and de-duplicates', () => {
    const components: ChangedComponent[] = [
      { type: 'ApexClass', member: 'Zeta', lastModifiedDate: '', lastModifiedBy: '' },
      { type: 'ApexClass', member: 'Alpha', lastModifiedDate: '', lastModifiedBy: '' },
      { type: 'ApexClass', member: 'Alpha', lastModifiedDate: '', lastModifiedBy: '' },
      { type: 'Flow', member: 'My_Flow', lastModifiedDate: '', lastModifiedBy: '' },
    ];

    const xml = buildPackageXml(components, '60.0');

    expect(xml, 'Flow type group should come after ApexClass').to.match(
      /ApexClass[\s\S]*Flow/
    );
    expect(xml, 'Alpha should appear before Zeta').to.match(/Alpha[\s\S]*Zeta/);
    expect(
      (xml.match(/<members>Alpha<\/members>/g) ?? []).length,
      'duplicate member should collapse to one entry'
    ).to.equal(1);
    expect(xml, 'should pin the API version').to.contain('<version>60.0</version>');
  });

  it('strips a leading v from the api version', () => {
    const xml = buildPackageXml([], 'v59.0');
    expect(xml, 'leading v should be stripped').to.contain('<version>59.0</version>');
  });

  it('escapes XML-significant characters in member names', () => {
    const components: ChangedComponent[] = [
      { type: 'CustomLabel', member: 'A & B <test>', lastModifiedDate: '', lastModifiedBy: '' },
    ];
    const xml = buildPackageXml(components, '60.0');
    expect(xml, 'ampersand and angle brackets should be escaped').to.contain(
      '<members>A &amp; B &lt;test&gt;</members>'
    );
  });
});

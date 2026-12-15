# Follow-up invitation checks

After the first review of the candidate, a fresh export of the same Git tree was built on Pro6000. In a temporary copy of [the prediction test](../../../e2e/prediction.mjs), insert these assertions immediately after the wait for `0.4 kWh`. Run the extended suite once per browser. The application files stayed unchanged.

```js
  await p3.getByRole('button', {name:'Exit invitation'}).click();
  assert.equal(new URL(p3.url()).hash, '');
  assert.equal(await p3.locator('#leave-invite').isVisible(),false);
  await p3.setInputFiles('#local-paper',{name:'new.pdf',mimeType:'application/pdf',buffer:Buffer.concat([bytes, Buffer.from(' ')])});
  await p3.locator('dialog.prediction').waitFor();
  console.log('PASS Exit invitation, clear invalid link and open different bytes in the same tab');
  assert.equal(await page.getByRole('button', {name:'Ask a classmate'}).count(),0);
  assert.equal(await page.locator('.prediction input[readonly]').count(),0);
  console.log('PASS Training round has neither invitation button nor previous link');
  await page.getByText('Try another condition', {exact:true}).click();
  await page.getByRole('radio', {name:'Kite'}).check();
  await page.getByRole('button', {name:'Lock in my guess'}).click();
  await page.getByRole('button', {name:'Ask a classmate'}).click();
  assert.equal(await page.locator('.prediction input[readonly]').inputValue(),link);
  console.log('PASS returning to Test produces the same invitation');
```

[Supplemental log](peer-extra.log) SHA-256 `2e351f120444298be7eec9e5c0af3bffc29516420ad088d53c88508e9dc14af0`.

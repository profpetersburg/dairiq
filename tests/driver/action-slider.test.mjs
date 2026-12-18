import test from 'node:test';
import assert from 'node:assert/strict';
import {slideConfirmed} from '../../components/driver/journey.ts';
test('slide requires 85 percent of the available track, not a tap',()=>{
 assert.equal(slideConfirmed(0,200),false);
 assert.equal(slideConfirmed(169,200),false);
 assert.equal(slideConfirmed(170,200),true);
 assert.equal(slideConfirmed(250,200),true);
 assert.equal(slideConfirmed(0,0),false);
});

import {sliderGeometry, sliderPosition, sliderFill} from '../../components/driver/slider-gesture.ts';
test('thumb follows pixel movement immediately and clamps within measured track',()=>{
 const geometry=sliderGeometry(312,56);
 assert.equal(geometry.travel,256);
 assert.equal(sliderPosition(48,48,geometry.travel),0);
 assert.equal(sliderPosition(48,112,geometry.travel),64);
 assert.equal(sliderPosition(48,420,geometry.travel),256);
 assert.equal(sliderPosition(48,10,geometry.travel),0);
 assert.equal(sliderPosition(48,88,geometry.travel),40);
});
test('geometry uses the actual thumb size and fill reaches the exact end',()=>{
 const geometry=sliderGeometry(280,52);
 assert.equal(geometry.travel,228);
 assert.equal(sliderFill(0,geometry),52/280);
 assert.equal(sliderFill(114,geometry),166/280);
 assert.equal(sliderFill(228,geometry),1);
 assert.equal(sliderFill(500,geometry),1);
});
test('zero-width and invalid geometry cannot confirm a drag',()=>{
 const geometry=sliderGeometry(45,56);
 assert.equal(geometry.travel,0);
 assert.equal(sliderPosition(0,500,geometry.travel),0);
 assert.equal(slideConfirmed(500,geometry.travel),false);
 assert.equal(sliderPosition(0,Infinity,200),0);
 assert.equal(sliderGeometry(NaN,56).travel,0);
});

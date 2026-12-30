// All radii are in Saturn equatorial radii. Follow the gaps in the
// original strip, filtering their edges over the projected pixel width.
// Use exactly the same profile for shadows, dust and solid ice.
export const ringProfile=`
float ringLane(float r,float mid,float halfWidth,float pixel){
  float margin=halfWidth+pixel;
  return (1.-smoothstep(max(0.,halfWidth-pixel),margin,abs(r-mid)))*min(1.,halfWidth/max(pixel,.000001));
}
float ringDensity(float r,float alpha,float pixel){
  float e=max(.00014,.56*pixel);
  float gap=ringLane(r,1.960,.035,e);
  float inner=ringLane(r,1.475,.0018,e);
  float outer=ringLane(r,2.214,.0031,e)+ringLane(r,2.257,.00075,e);
  float lane=ringLane(r,1.965,.0025,e)+ringLane(r,1.944,.00091,e);
  float thin=ringLane(r,2.325,.0011,e);
  float optical=alpha*(1.-.872*gap)*(1.-.53*inner)*(1.-.955*outer);
  return clamp(optical+.073*lane+.17*thin,0.,1.);
}
`;
